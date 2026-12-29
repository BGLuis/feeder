import { chromium } from 'playwright';
import { decryptSecret } from '../common/crypto/secret-box';
import { stripTags } from '../common/html/tags';
import {
  assertUrlAllowed,
  safeFetch,
  SsrfBlockedError,
} from '../common/net/ssrf-guard';
import { isUrlTooLong } from '../common/net/url-length';
import { ApiConfigDto, SelectorsDto, TestSourceDto } from './dto/feeds.dto';
import { SourceType } from './entities/source.entity';
import { newestFirst } from '../scraper/scraper.helpers';
import Parser = require('./feed-parser');

export interface PreviewItem {
  title: string;
  url: string;
  content?: string;
  imageUrl?: string | null;
  publishedAt?: string | null;
  author?: string | null;
}

export interface TestSourceResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  feedTitle?: string;
  items: PreviewItem[];
  error?: string;
}

const PREVIEW_TIMEOUT_MS = 12_000;
const PREVIEW_MAX_ITEMS = 3;
const PREVIEW_BYTES_MAX = 5 * 1024 * 1024;

export function getByDotPath(obj: unknown, path?: string): unknown {
  if (!obj || !path) return undefined;
  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .map((p) => p.trim())
    .filter(Boolean);
  let current: any = obj;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}

export function resolveHeaders(
  rawHeaders: Record<string, string> | string | undefined,
): Record<string, string> {
  if (!rawHeaders) return {};
  if (typeof rawHeaders === 'string') {
    const plain = decryptSecret(rawHeaders);
    try {
      const parsed = JSON.parse(plain);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return rawHeaders;
}

function toScalarString(value: unknown): string | undefined {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return String(value);
  }
  return undefined;
}

export function interpolateUrlTemplate(
  template: string,
  item: Record<string, unknown>,
  rawId?: unknown,
): string {
  return template
    .replace(
      /\{\{\s*id\s*\}\}/g,
      encodeURIComponent(toScalarString(rawId) ?? ''),
    )
    .replace(/\{\{\s*([a-zA-Z0-9_.[\]]+)\s*\}\}/g, (_m, key: string) => {
      const val = toScalarString(getByDotPath(item, key));
      return val !== undefined ? encodeURIComponent(val) : '';
    });
}

function parseSelectorAndAttr(raw?: string): {
  selector: string;
  attr?: string;
} | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  const atIdx = trimmed.lastIndexOf('@');
  if (atIdx > 0 && !trimmed.slice(atIdx + 1).includes(' ')) {
    const selector = trimmed.slice(0, atIdx).trim();
    const attr = trimmed.slice(atIdx + 1).trim();
    if (selector && attr) return { selector, attr };
  }
  return { selector: trimmed };
}

function resolveMaybeRelative(
  raw: string | null | undefined,
  base: string,
): string | null {
  if (!raw || isUrlTooLong(raw)) return null;
  try {
    const url = new URL(raw, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function mapApiItems(
  json: unknown,
  baseUrl: string,
  apiConfig?: ApiConfigDto,
): PreviewItem[] {
  const rawList = apiConfig?.itemsPath
    ? getByDotPath(json, apiConfig.itemsPath)
    : Array.isArray(json)
      ? json
      : (getByDotPath(json, 'items') ?? getByDotPath(json, 'data'));

  if (!Array.isArray(rawList)) return [];

  const items: PreviewItem[] = [];
  for (const entry of rawList.slice(0, PREVIEW_MAX_ITEMS)) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const rawId = apiConfig?.idPath
      ? getByDotPath(record, apiConfig.idPath)
      : record.id;
    const titleVal = apiConfig?.titlePath
      ? getByDotPath(record, apiConfig.titlePath)
      : (record.title ?? record.name);
    const urlVal = apiConfig?.urlPath
      ? getByDotPath(record, apiConfig.urlPath)
      : (record.url ?? record.link);
    const rawUrl =
      typeof urlVal === 'string' && urlVal.trim()
        ? urlVal.trim()
        : apiConfig?.urlTemplate
          ? interpolateUrlTemplate(apiConfig.urlTemplate, record, rawId)
          : '';
    const resolvedUrl = resolveMaybeRelative(rawUrl, baseUrl) ?? baseUrl;
    const contentVal = apiConfig?.contentPath
      ? getByDotPath(record, apiConfig.contentPath)
      : (record.content ?? record.summary ?? record.description);
    const imageVal = apiConfig?.imagePath
      ? getByDotPath(record, apiConfig.imagePath)
      : (record.imageUrl ?? record.image);
    const dateVal = apiConfig?.datePath
      ? getByDotPath(record, apiConfig.datePath)
      : (record.publishedAt ?? record.date ?? record.created_at);

    const titleStr = toScalarString(titleVal) ?? 'Untitled';
    const contentStr = toScalarString(contentVal);
    const dateStr = toScalarString(dateVal);

    items.push({
      title: titleStr.slice(0, 512),
      url: resolvedUrl,
      content: contentStr !== undefined ? contentStr.slice(0, 500) : undefined,
      imageUrl:
        typeof imageVal === 'string'
          ? resolveMaybeRelative(imageVal, baseUrl)
          : null,
      publishedAt: dateStr ?? null,
    });
  }
  return items;
}

export async function runTestSource(
  dto: TestSourceDto,
  resolvedType: SourceType,
  allowedHosts: string,
): Promise<TestSourceResult> {
  const start = Date.now();
  await assertUrlAllowed(dto.url, allowedHosts);

  try {
    if (resolvedType === SourceType.API) {
      return await testApiSource(dto, allowedHosts, start);
    }
    if (resolvedType === SourceType.SCRAPE) {
      return await testScrapeSource(dto, allowedHosts, start);
    }
    return await testRssSource(dto, allowedHosts, start);
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      throw err;
    }
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      items: [],
      error: (err as Error).message || 'Preview failed',
    };
  }
}

async function testRssSource(
  dto: TestSourceDto,
  allowedHosts: string,
  start: number,
): Promise<TestSourceResult> {
  const res = await safeFetch(
    dto.url,
    {
      headers: {
        accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
      signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
    },
    allowedHosts,
  );
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      latencyMs: Date.now() - start,
      items: [],
      error: `Feed responded with status ${res.status}`,
    };
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > PREVIEW_BYTES_MAX) {
    return {
      ok: false,
      status: res.status,
      latencyMs: Date.now() - start,
      items: [],
      error: 'Feed exceeds 5MB limit',
    };
  }
  const parser = new Parser({
    customFields: {
      item: [
        ['media:content', 'mediaContent', { keepArray: true }],
        ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
      ],
    },
  });
  const feed = await parser.parseString(buf.toString('utf8'));
  const items: PreviewItem[] = newestFirst(feed.items || [])
    .slice(0, PREVIEW_MAX_ITEMS)
    .map((item) => ({
      title: String(item.title || 'Untitled').slice(0, 512),
      url: String(item.link || dto.url),
      content: stripTags(item.contentSnippet || item.content || '')
        .trim()
        .slice(0, 500),
      imageUrl: (item as any).enclosure?.url ?? null,
      publishedAt: item.pubDate ?? item.isoDate ?? null,
      author: (item as any).creator ?? (item as any).author ?? null,
    }));

  return {
    ok: true,
    status: res.status,
    latencyMs: Date.now() - start,
    feedTitle: feed.title || undefined,
    items,
  };
}

async function testApiSource(
  dto: TestSourceDto,
  allowedHosts: string,
  start: number,
): Promise<TestSourceResult> {
  const api = dto.apiConfig ?? {};
  const method = api.method ?? 'GET';
  const headers: Record<string, string> = {
    accept: 'application/json, */*',
    ...resolveHeaders(api.headers),
  };
  let body: string | undefined;
  if (method === 'POST' && api.body !== undefined) {
    body = typeof api.body === 'string' ? api.body : JSON.stringify(api.body);
    if (!headers['content-type'] && !headers['Content-Type']) {
      headers['content-type'] = 'application/json';
    }
  }

  const res = await safeFetch(
    dto.url,
    {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
    },
    allowedHosts,
  );
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      latencyMs: Date.now() - start,
      items: [],
      error: `API responded with status ${res.status}`,
    };
  }
  const text = await res.text();
  const json = JSON.parse(text);
  const items = mapApiItems(json, dto.url, api);

  return {
    ok: true,
    status: res.status,
    latencyMs: Date.now() - start,
    items,
  };
}

async function readSelectorValue(
  scope: { $(sel: string): Promise<any> },
  rawSelector: string | undefined,
  defaultAttr?: string,
): Promise<string | null> {
  const parsed = parseSelectorAndAttr(rawSelector);
  if (!parsed) return null;
  const el = await scope.$(parsed.selector);
  if (!el) return null;
  const attr = parsed.attr ?? defaultAttr;
  if (attr) {
    return await el.getAttribute(attr);
  }
  return await el.innerText();
}

async function testScrapeSource(
  dto: TestSourceDto,
  allowedHosts: string,
  start: number,
): Promise<TestSourceResult> {
  const selectors: SelectorsDto = dto.selectors ?? {};
  let storageState: any;
  if (dto.authStorageState) {
    try {
      storageState = JSON.parse(decryptSecret(dto.authStorageState));
    } catch {
      storageState = undefined;
    }
  }

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      ...(storageState && !selectors.script ? { storageState } : {}),
    });
    const page = await context.newPage();
    const res = await page.goto(dto.url, {
      waitUntil: 'domcontentloaded',
      timeout: PREVIEW_TIMEOUT_MS,
    });
    const status = res?.status() ?? 200;
    if (res && !res.ok() && status >= 400) {
      return {
        ok: false,
        status,
        latencyMs: Date.now() - start,
        items: [],
        error: `Page responded with status ${status}`,
      };
    }

    const origin = new URL(dto.url).origin;
    const feedTitle = (await page.title()) || undefined;

    if (selectors.script) {
      const results = await page.evaluate(
        `(async () => { ${selectors.script} })()`,
      );
      const items: PreviewItem[] = Array.isArray(results)
        ? results.slice(0, PREVIEW_MAX_ITEMS).map((item) => ({
            title: String(item?.title ?? 'Untitled').slice(0, 512),
            url: resolveMaybeRelative(item?.url, origin) ?? dto.url,
            content: item?.content
              ? String(item.content).slice(0, 500)
              : undefined,
            imageUrl: resolveMaybeRelative(
              item?.imageUrl ?? item?.image,
              origin,
            ),
            publishedAt: item?.date ? String(item.date) : null,
            author: item?.author ? String(item.author) : null,
          }))
        : [];
      return {
        ok: true,
        status,
        latencyMs: Date.now() - start,
        feedTitle,
        items,
      };
    }

    if (selectors.item) {
      await page
        .waitForSelector(selectors.item, { timeout: 6_000 })
        .catch(() => undefined);
      const elements = (await page.$$(selectors.item)).slice(
        0,
        PREVIEW_MAX_ITEMS,
      );
      const items: PreviewItem[] = [];
      for (const el of elements) {
        const title =
          (await readSelectorValue(el, selectors.title))?.trim() || 'Untitled';
        const rawUrl = await readSelectorValue(
          el,
          selectors.url ?? selectors.link,
          'href',
        );
        const content =
          (await readSelectorValue(el, selectors.content))?.trim() || undefined;
        const rawImage = await readSelectorValue(
          el,
          selectors.imageUrl ?? selectors.image,
          'src',
        );
        const date =
          (await readSelectorValue(el, selectors.date))?.trim() || null;
        const author =
          (await readSelectorValue(el, selectors.author))?.trim() || null;
        items.push({
          title: title.slice(0, 512),
          url: resolveMaybeRelative(rawUrl, origin) ?? dto.url,
          content: content?.slice(0, 500),
          imageUrl: resolveMaybeRelative(rawImage, origin),
          publishedAt: date,
          author,
        });
      }
      return {
        ok: true,
        status,
        latencyMs: Date.now() - start,
        feedTitle,
        items,
      };
    }

    const title =
      (await readSelectorValue(page, selectors.title))?.trim() ||
      feedTitle ||
      'Untitled';
    const rawUrl = await readSelectorValue(
      page,
      selectors.url ?? selectors.link,
      'href',
    );
    const content =
      (await readSelectorValue(page, selectors.content))?.trim() || undefined;
    const rawImage = await readSelectorValue(
      page,
      selectors.imageUrl ?? selectors.image,
      'src',
    );
    const date =
      (await readSelectorValue(page, selectors.date))?.trim() || null;
    const author =
      (await readSelectorValue(page, selectors.author))?.trim() || null;

    await assertUrlAllowed(dto.url, allowedHosts);

    return {
      ok: true,
      status,
      latencyMs: Date.now() - start,
      feedTitle,
      items: [
        {
          title: title.slice(0, 512),
          url: resolveMaybeRelative(rawUrl, origin) ?? dto.url,
          content: content?.slice(0, 500),
          imageUrl: resolveMaybeRelative(rawImage, origin),
          publishedAt: date,
          author,
        },
      ],
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
}
