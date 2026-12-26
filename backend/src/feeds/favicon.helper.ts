import { findTags } from '../common/html/tags';
import { assertUrlAllowed, safeFetch } from '../common/net/ssrf-guard';
import { isUrlTooLong } from '../common/net/url-length';

export interface FaviconAsset {
  buffer: Buffer;
  contentType: string;
}

interface CacheEntry {
  asset: FaviconAsset | null;
  expiresAt: number;
}

const CACHE_MAX = 500;
const SUCCESS_TTL_MS = 12 * 60 * 60 * 1000;
const MISS_TTL_MS = 60 * 60 * 1000;
const ICON_MAX_BYTES = 256 * 1024;
const HTML_MAX_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 4000;

const faviconCache = new Map<string, CacheEntry>();

function setCache(origin: string, asset: FaviconAsset | null) {
  if (faviconCache.size >= CACHE_MAX) {
    const oldestKey = faviconCache.keys().next().value;
    if (oldestKey) faviconCache.delete(oldestKey);
  }
  faviconCache.set(origin, {
    asset,
    expiresAt: Date.now() + (asset ? SUCCESS_TTL_MS : MISS_TTL_MS),
  });
}

function normalizeImageContentType(
  header: string | null,
  url: string,
  buf: Buffer,
): string | null {
  const ct = (header || '').split(';')[0].trim().toLowerCase();
  if (ct.startsWith('image/')) {
    return ct;
  }
  // Check magic bytes for servers serving .ico/.png as application/octet-stream
  if (buf.length >= 4) {
    // ICO: 00 00 01 00
    if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) {
      return 'image/x-icon';
    }
    // PNG: 89 50 4E 47
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return 'image/png';
    }
    // GIF: 47 49 46 38
    if (
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38
    ) {
      return 'image/gif';
    }
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
  }
  if (url.toLowerCase().endsWith('.svg')) {
    const head = buf.subarray(0, 256).toString('utf8').toLowerCase();
    if (head.includes('<svg')) return 'image/svg+xml';
  }
  return null;
}

async function tryFetchImage(
  targetUrl: string,
  allowedHosts?: string,
): Promise<FaviconAsset | null> {
  try {
    const res = await safeFetch(
      targetUrl,
      {
        headers: {
          accept:
            'image/avif,image/webp,image/png,image/svg+xml,image/x-icon,image/*;q=0.8',
          'user-agent': 'Feeder/2.0 (+https://localhost)',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
      allowedHosts,
    );
    if (!res.ok) return null;
    const lenHeader = Number(res.headers.get('content-length') || 0);
    if (lenHeader > ICON_MAX_BYTES) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > ICON_MAX_BYTES) return null;

    const contentType = normalizeImageContentType(
      res.headers.get('content-type'),
      targetUrl,
      buf,
    );
    if (!contentType) return null;

    return { buffer: buf, contentType };
  } catch {
    return null;
  }
}

function extractIconLinks(html: string, baseOrigin: string): string[] {
  const links: string[] = [];
  for (const tag of findTags(html, 'link')) {
    const relMatch = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const rel = (
      relMatch?.[1] ||
      relMatch?.[2] ||
      relMatch?.[3] ||
      ''
    ).toLowerCase();
    if (
      !rel ||
      (!rel.split(/\s+/).includes('icon') &&
        rel !== 'shortcut icon' &&
        rel !== 'apple-touch-icon')
    ) {
      continue;
    }
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(
      tag,
    );
    const href = hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3];
    if (!href || isUrlTooLong(href) || href.startsWith('data:')) {
      continue;
    }
    try {
      const resolved = new URL(href, baseOrigin);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        links.push(resolved.toString());
      }
    } catch {
      /* ignore malformed href */
    }
  }
  return links;
}

export async function fetchSiteFavicon(
  rawUrl: string,
  allowedHosts?: string,
): Promise<FaviconAsset | null> {
  const parsed = await assertUrlAllowed(rawUrl, allowedHosts);
  const origin = parsed.origin;

  const cached = faviconCache.get(origin);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.asset;
  }

  const direct = await tryFetchImage(`${origin}/favicon.ico`, allowedHosts);
  if (direct) {
    setCache(origin, direct);
    return direct;
  }

  try {
    const pageRes = await safeFetch(
      `${origin}/`,
      {
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'user-agent': 'Feeder/2.0 (+https://localhost)',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
      allowedHosts,
    );
    if (pageRes.ok) {
      const ct = (pageRes.headers.get('content-type') || '').toLowerCase();
      if (!ct || ct.includes('text/html') || ct.includes('xhtml')) {
        const buf = Buffer.from(await pageRes.arrayBuffer());
        const html = buf.subarray(0, HTML_MAX_BYTES).toString('utf8');
        const candidates = extractIconLinks(html, origin).slice(0, 4);
        for (const candidate of candidates) {
          const icon = await tryFetchImage(candidate, allowedHosts);
          if (icon) {
            setCache(origin, icon);
            return icon;
          }
        }
      }
    }
  } catch {
    /* ignore HTML discovery failure */
  }

  setCache(origin, null);
  return null;
}

export function clearFaviconCache(): void {
  faviconCache.clear();
}
