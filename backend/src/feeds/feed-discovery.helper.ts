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
// Same limit as SubscribeDto.url.
const URL_MAX = 2048;
const FEEDS_MAX = 20;
const TITLE_MAX = 200;
const READ_ATTRIBUTES = ['rel', 'type', 'href', 'title'];
const FEED_TYPES = ['application/rss+xml', 'application/atom+xml'];

/**
 * Both patterns also accept the end of the input where a construct is unclosed,
 * so each match consumes what it read instead of failing. Nothing is read again
 * from a later `<`, which keeps the scan linear on hostile HTML.
 */
const HTML_TOKEN =
  /<!--[\s\S]*?(?:-->|$)|<(script|style)(?=[\s/>])[\s\S]*?(?:<\/\1|$)|<(link|base)(?=[\s/>])/gi;
/** Next attribute, or the `>` of the tag. As in HTML, quotes delimit only after `=`. */
const ATTRIBUTE =
  /[\s/]*(?:(>)|([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]*)))?)/y;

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

/** Attributes of the tag whose name ends at `start`; null when it is never closed. */
function readAttributes(
  html: string,
  start: number,
): { attributes: Map<string, string>; end: number } | null {
  const attributes = new Map<string, string>();
  ATTRIBUTE.lastIndex = start;
  let match: RegExpExecArray | null;
  while ((match = ATTRIBUTE.exec(html)) !== null) {
    const [, close, name, double, single, bare] = match;
    if (close) return { attributes, end: ATTRIBUTE.lastIndex };
    const key = name.toLowerCase();
    if (!READ_ATTRIBUTES.includes(key) || attributes.has(key)) continue;
    attributes.set(
      key,
      decodeHTMLStrict(double ?? single ?? bare ?? '').trim(),
    );
  }
  return null;
}

function mediaType(link: Map<string, string>): string {
  return (link.get('type') ?? '').split(';')[0].trim().toLowerCase();
}

function isFeedLink(link: Map<string, string>): boolean {
  const rel = (link.get('rel') ?? '').toLowerCase().split(/\s+/);
  return rel.includes('alternate') && FEED_TYPES.includes(mediaType(link));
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
  HTML_TOKEN.lastIndex = 0;
  let token: RegExpExecArray | null;
  while ((token = HTML_TOKEN.exec(html)) !== null) {
    const tag = token[2]?.toLowerCase();
    if (!tag) continue;
    const parsed = readAttributes(html, HTML_TOKEN.lastIndex);
    if (!parsed) break;
    HTML_TOKEN.lastIndex = parsed.end;
    if (tag === 'base') baseHref ??= parsed.attributes.get('href');
    else if (isFeedLink(parsed.attributes)) links.push(parsed.attributes);
  }
  const base = resolveUrl(baseHref ?? '', pageUrl) ?? pageUrl;

  const feeds = new Map<string, DiscoveredFeed>();
  for (const link of links) {
    if (feeds.size >= FEEDS_MAX) break;
    const href = link.get('href');
    if (!href) continue;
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
    feeds.set(url, { url, ...(title ? { title } : {}), type: mediaType(link) });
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
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    },
    allowedHosts,
  );
  if (!res.ok) throw new Error(`status ${res.status}`);

  const body = await readCapped(res);
  if (await isFeed(body)) return [{ url }];
  return extractFeedLinks(body, res.url || url);
}
