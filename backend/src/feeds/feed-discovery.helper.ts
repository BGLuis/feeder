import { decodeHTMLStrict } from 'entities';
import Parser from 'rss-parser';
import { isSyntacticallySafeUrl, safeFetch } from '../common/net/ssrf-guard';

export interface DiscoveredFeed {
  url: string;
  title?: string;
  type?: string;
}

const FETCH_TIMEOUT_MS = 8_000;
// Same limit as the scraper: a larger feed could not be fetched later anyway.
const BODY_MAX_BYTES = 5 * 1024 * 1024;
const HTML_SCAN_CHARS = 512 * 1024;
// Same limit as SubscribeDto.url.
const URL_MAX = 2048;
const FEEDS_MAX = 20;
const TITLE_MAX = 200;
const FEED_TYPES = ['application/rss+xml', 'application/atom+xml'];

/**
 * Every alternative also accepts the end of the input, so an unclosed comment,
 * script, tag or quote consumes the rest instead of failing. A match that never
 * fails cannot be retried from each `<`, which keeps the scan linear on hostile
 * HTML.
 */
const HTML_TOKENS =
  /<!--[\s\S]*?(?:-->|$)|<(script|style)(?=[\s/>])[\s\S]*?(?:<\/\1|$)|<(link|base)(?=[\s/>])((?:[^>"']+|"[^"]*(?:"|$)|'[^']*(?:'|$))*)/gi;
const ATTRIBUTES =
  /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body) {
    chunks.push(chunk);
    size += chunk.byteLength;
    if (size >= BODY_MAX_BYTES) break;
  }
  return Buffer.concat(chunks).subarray(0, BODY_MAX_BYTES).toString('utf8');
}

async function isFeed(body: string): Promise<boolean> {
  if (!/<(?:rss|feed|rdf:RDF)[\s>]/.test(body)) return false;
  try {
    await new Parser().parseString(body);
    return true;
  } catch {
    return false;
  }
}

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const [, name, double, single, bare] of tag.matchAll(ATTRIBUTES)) {
    const key = name.toLowerCase();
    if (attributes.has(key)) continue;
    attributes.set(
      key,
      decodeHTMLStrict(double ?? single ?? bare ?? '').trim(),
    );
  }
  return attributes;
}

function resolveUrl(href: string, base: string): string | null {
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

export function extractFeedLinks(
  html: string,
  pageUrl: string,
): DiscoveredFeed[] {
  const links: Map<string, string>[] = [];
  let baseHref: string | undefined;
  for (const [, , tag, rawAttributes] of html.matchAll(HTML_TOKENS)) {
    if (!tag) continue;
    const attributes = parseAttributes(rawAttributes);
    if (tag.toLowerCase() === 'link') links.push(attributes);
    else baseHref ??= attributes.get('href');
  }
  const base = resolveUrl(baseHref ?? '', pageUrl) ?? pageUrl;

  const feeds = new Map<string, DiscoveredFeed>();
  for (const link of links) {
    if (feeds.size >= FEEDS_MAX) break;
    const rel = (link.get('rel') ?? '').toLowerCase().split(/\s+/);
    const type = (link.get('type') ?? '').split(';')[0].trim().toLowerCase();
    const href = link.get('href');
    if (!href || !rel.includes('alternate') || !FEED_TYPES.includes(type)) {
      continue;
    }
    const url = resolveUrl(href, base);
    if (
      !url ||
      feeds.has(url) ||
      url.length > URL_MAX ||
      !isSyntacticallySafeUrl(url)
    ) {
      continue;
    }
    const title = link.get('title')?.slice(0, TITLE_MAX);
    feeds.set(url, { url, ...(title ? { title } : {}), type });
  }
  return [...feeds.values()];
}

/**
 * Feeds offered by the page at `url`, main feed first, or `url` itself when it
 * already is a feed (https://www.rssboard.org/rss-autodiscovery).
 */
export async function discoverFeeds(
  url: string,
  allowedHosts: string,
): Promise<DiscoveredFeed[]> {
  const res = await safeFetch(
    url,
    {
      headers: {
        // What the scraper sends, so a URL that negotiates its content is judged
        // by the answer the scraper will get.
        accept: 'application/rss+xml, application/xml, text/xml, */*',
        'user-agent': 'Feeder/2.0 (+https://localhost)',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    },
    allowedHosts,
  );
  if (!res.ok) throw new Error(`status ${res.status}`);

  const body = await readCapped(res);
  if (await isFeed(body)) return [{ url }];
  return extractFeedLinks(body.slice(0, HTML_SCAN_CHARS), res.url || url);
}
