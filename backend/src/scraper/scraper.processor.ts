import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { BeforeApplicationShutdown, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Job, Queue } from 'bullmq';

import Parser = require('../feeds/feed-parser');

import { Browser, chromium } from 'playwright';
import { DataSource, In, Repository } from 'typeorm';
import {
  AlertsService,
  findOptionalRepository,
} from '../alerts/alerts.service';
import { decryptSecret } from '../common/crypto/secret-box';
import { findTags, readSocialImage, stripTags } from '../common/html/tags';
import { assertUrlAllowed, safeFetch } from '../common/net/ssrf-guard';
import { isUrlTooLong } from '../common/net/url-length';
import { Article } from '../feeds/entities/article.entity';
import { DeletedArticle } from '../feeds/entities/deleted-article.entity';
import {
  Source,
  SOURCE_VALIDATOR_MAX,
  SourceType,
} from '../feeds/entities/source.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import { matchesSubscriptionFilter } from '../feeds/subscription-filter.helper';
import { Webhook } from '../webhooks/entities/webhook.entity';
import { renderWebhookPayload } from '../webhooks/webhook-payload';
import {
  ApiConfig,
  customFeedMatchesSubscription,
  DeliveryMode,
  getByDotPath,
  interpolateUrlTemplate,
  newestFirst,
  parseDateValue,
  parseSelectorWithAttr,
  resolveApiHeaders,
  sha256Hex,
  toScalarString,
} from './scraper.helpers';

export const URL_MAX = 700;
const TITLE_MAX = 512;
const CONTENT_MAX = 8_000;
const MAX_ITEMS = 50;
const MAX_DIGEST_ITEMS = 300;
// Below this pixel dimension an image is almost always an icon, avatar or
// tracking pixel — not worth showing as an article cover.
const MIN_IMAGE_DIM = 200;
// A width we ask CDNs for when we can only see a small one in the feed.
const TARGET_IMAGE_WIDTH = 1600;
// Per feed run, how many article pages we may fetch just to read `og:image`.
const OG_FETCH_MAX = 20;
const OG_FETCH_TIMEOUT_MS = 8_000;
const OG_HTML_SCAN_BYTES = 256 * 1024;
const FEED_BYTES_MAX = 5 * 1024 * 1024;
const NAV_TIMEOUT_MS = 30_000;
const SCRIPT_TIMEOUT_MS = 8_000;
const JOB_TIMEOUT_MS = 90_000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_DELAY_MS = 14 * 24 * HOUR_MS;
const MAX_BACKOFF_EXP = 12;

interface CollectedItem {
  title: string;
  url: string;
  content: string;
  imageUrl: string | null;
  publishedAt: Date;
  meta?: Record<string, any>;
}

function clamp(value: string | null | undefined, max: number): string {
  if (!value) return '';
  const s = String(value).trim();
  return s.length > max ? s.slice(0, max) : s;
}

function isHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** A cut validator would never match again, so one that is too long is dropped. */
function storableValidator(value: string | null): string | null {
  return value && value.length <= SOURCE_VALIDATOR_MAX ? value : null;
}

function resolveMaybeRelative(
  raw: string | null | undefined,
  base: string,
): string | null {
  if (!raw || isUrlTooLong(raw)) return null;
  try {
    return new URL(raw, base).toString();
  } catch {
    return null;
  }
}

function sanitizeImageUrl(
  raw: string | null | undefined,
  base: string,
): string | null {
  const resolved = resolveMaybeRelative(raw ?? undefined, base);
  if (!resolved || !isHttpUrl(resolved)) return null;
  return maximizeImageUrl(resolved);
}

/**
 * Rewrite a CDN/thumbnail image URL to point at the largest version the same
 * host can serve. This is not upscaling — feeds routinely embed a *resized*
 * URL (`?w=150`, `-150x150.jpg`, an image-proxy prefix) whose full-resolution
 * original is one transform away. We unwrap proxies and raise/drop size hints;
 * a wrong guess just 404s and the client falls back to its monogram.
 */
function maximizeImageUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }

  // 1. Image proxies that carry the real source as the trailing path segment
  //    (Substack: /image/fetch/w_150,c_limit/https%3A%2F%2F...).
  const proxied = u.pathname.match(/\/(https?%3A%2F%2F.+)$/i);
  if (proxied) {
    try {
      const inner = decodeURIComponent(proxied[1]);
      if (isHttpUrl(inner) && inner !== url) return maximizeImageUrl(inner);
    } catch {
      /* fall through */
    }
  }

  // 2. Query-string proxies (Next.js /_next/image?url=..., wsrv/images.weserv).
  for (const key of ['url', 'u', 'image', 'src']) {
    const inner = u.searchParams.get(key);
    if (!inner) continue;
    try {
      const decoded = decodeURIComponent(inner);
      const abs = decoded.startsWith('//') ? `https:${decoded}` : decoded;
      if (isHttpUrl(abs) && abs !== url) return maximizeImageUrl(abs);
    } catch {
      /* fall through */
    }
  }

  // 3. Cloudflare / Cloudinary path transforms: /cdn-cgi/image/width=200,.../rest
  u.pathname = u.pathname.replace(
    /\/(cdn-cgi\/image|image\/upload)\/([^/]+)\//i,
    (_m, prefix: string, opts: string) => {
      const raised = opts
        .replace(/(?:w|width)=\d+/i, `width=${TARGET_IMAGE_WIDTH}`)
        .replace(/w_\d+/i, `w_${TARGET_IMAGE_WIDTH}`)
        .replace(/,?(?:h|height)=\d+/i, '')
        .replace(/,?h_\d+/i, '')
        .replace(/,?q(?:uality)?[=_]\d+/i, '');
      return `/${prefix}/${raised}/`;
    },
  );

  // 4. WordPress-style resize suffix: name-1024x576.jpg -> name.jpg (WP keeps
  //    the original). Only when the embedded size is modest.
  const wp = u.pathname.match(
    /-(\d{2,4})x(\d{2,4})(\.(?:jpe?g|png|webp|gif))$/i,
  );
  if (wp && (toInt(wp[1]) < 1200 || toInt(wp[2]) < 1200)) {
    u.pathname = u.pathname.slice(0, u.pathname.length - wp[0].length) + wp[3];
  }

  // 5. Imageboard thumbnails: /!thumbs/<sha1>/125/123s.png -> /!media/<sha1>/123.png
  u.pathname = u.pathname.replace(
    /\/!thumbs\/([0-9a-f]{40})\/\d+\/(\d+)[a-z](\.\w+)$/i,
    '/!media/$1/$2$3',
  );

  // 6. Bare size hints in the query string.
  for (const p of [...u.searchParams.keys()]) {
    const key = p.toLowerCase();
    const n = parseInt(u.searchParams.get(p) ?? '', 10);
    if (!Number.isFinite(n)) continue;
    if ((key === 'w' || key === 'width' || key === 'maxwidth') && n < 1200) {
      u.searchParams.set(p, String(TARGET_IMAGE_WIDTH));
    } else if (key === 'h' || key === 'height' || key === 'maxheight') {
      u.searchParams.delete(p);
    } else if ((key === 'q' || key === 'quality') && n < 85) {
      u.searchParams.set(p, '90');
    } else if (
      ['size', 'sz', 'resize', 'fit', 'crop', 's'].includes(key) &&
      n < 500
    ) {
      u.searchParams.delete(p);
    }
  }

  return u.toString();
}

/** Heuristic: does this URL look like a small thumbnail worth replacing? */
function looksLikeThumbnail(url: string | null): boolean {
  if (!url) return true;
  return /(-\d{2,3}x\d{2,3}\.(?:jpe?g|png|webp)|[?&](?:w|width|h|height|size|sz)=\d{1,3}(?:&|$)|\/thumb(?:s|nail)?\/|_thumb\.|_small\.|=s\d{2,3}(?:-c)?$|\/\d{2,3}x\d{2,3}\/)/i.test(
    url,
  );
}

function toInt(value: string | number | null | undefined): number {
  const n = parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) ? n : 0;
}

/** Pick the highest-resolution candidate from a `srcset` attribute. */
function largestFromSrcset(srcset: string | null | undefined): string | null {
  if (!srcset) return null;
  let best: { url: string; weight: number } | null = null;
  for (const part of srcset.split(',')) {
    const [url, descriptor] = part.trim().split(/\s+/, 2);
    if (!url) continue;
    const weight = descriptor?.endsWith('w')
      ? toInt(descriptor)
      : descriptor?.endsWith('x')
        ? parseFloat(descriptor) * 1000
        : 1;
    if (!best || weight > best.weight) best = { url, weight };
  }
  return best?.url ?? null;
}

/**
 * Choose the largest usable image from raw HTML: prefer the `<img>` with the
 * biggest declared width, fall back to the first, and mine `srcset` for a
 * higher-resolution source than the bare `src`.
 */
function pickLargestImgFromHtml(html: string): string | null {
  const tags = findTags(String(html), 'img');
  let best: { url: string; width: number } | null = null;
  let firstAny: string | null = null;
  for (const tag of tags) {
    const src =
      largestFromSrcset(tag.match(/srcset=["']([^"']+)["']/i)?.[1]) ??
      tag.match(/\bsrc=["']([^"']+)["']/i)?.[1] ??
      tag.match(/data-(?:src|original|lazy-src)=["']([^"']+)["']/i)?.[1] ??
      null;
    if (!src || src.startsWith('data:')) continue;
    if (!firstAny) firstAny = src;
    const width = toInt(tag.match(/\bwidth=["']?(\d+)/i)?.[1]);
    if (width && width < MIN_IMAGE_DIM) continue;
    if (!best || width > best.width) best = { url: src, width };
  }
  return best?.url ?? firstAny;
}

interface MediaEntry {
  $?: { url?: string; width?: string; type?: string; medium?: string };
}

/** Largest `$.url` from an array/single of `media:*` entries with `$.width`. */
function pickLargestMedia(
  entries: MediaEntry | MediaEntry[] | null | undefined,
): string | null {
  const list = Array.isArray(entries) ? entries : entries ? [entries] : [];
  let best: { url: string; width: number } | null = null;
  for (const entry of list) {
    const attrs = entry?.$;
    const url = attrs?.url;
    if (!url) continue;
    const type = String(attrs.type ?? attrs.medium ?? '');
    if (type && !type.startsWith('image') && type !== 'image') continue;
    const width = toInt(attrs.width);
    if (!best || width > best.width) best = { url, width };
  }
  return best?.url ?? null;
}

@Processor('scraper', { concurrency: 2, lockDuration: 120_000 })
export class ScraperProcessor
  extends WorkerHost
  implements BeforeApplicationShutdown
{
  private readonly logger = new Logger(ScraperProcessor.name);
  private browser: Browser | null = null;
  private browserPromise: Promise<Browser> | null = null;
  private isShuttingDown = false;

  private rssParser = new Parser({
    customFields: {
      item: [
        ['media:content', 'mediaContent', { keepArray: true }],
        ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
        ['media:group', 'mediaGroup'],
      ],
    },
  });

  constructor(
    @InjectRepository(Article)
    private articleRepository: Repository<Article>,
    @InjectRepository(Source) private sourceRepository: Repository<Source>,
    @InjectRepository(Subscription)
    private subscriptionRepository: Repository<Subscription>,
    @InjectRepository(Webhook)
    private webhookRepository: Repository<Webhook>,
    @InjectQueue('webhooks') private webhooksQueue: Queue,
    private readonly config: ConfigService,
    @Optional()
    @InjectQueue('intelligence')
    private readonly intelligenceQueue?: Queue,
    @Optional()
    private readonly alertsService?: AlertsService,
    @Optional()
    private readonly dataSource?: DataSource,
  ) {
    super();
  }

  async beforeApplicationShutdown(signal?: string) {
    this.isShuttingDown = true;
    this.logger.log(
      `Shutdown signal received (${signal}): closing scraper worker first`,
    );
    if (this.worker) {
      await this.worker.close();
    }
    this.logger.log('Closing Playwright browser');
    if (this.browser) {
      await this.browser.close().catch(() => undefined);
      this.browser = null;
    }
  }

  private get allowedHosts(): string | undefined {
    return this.config.get<string>('SSRF_ALLOWED_HOSTS');
  }

  private resolveDeliveryMode(source: Source): DeliveryMode {
    const mode = (source as any).deliveryMode;
    if (mode === 'DIGEST' || mode === 'NOTICE') return mode;
    return 'INDIVIDUAL';
  }

  private async getBrowser(): Promise<Browser> {
    if (this.isShuttingDown) {
      throw new Error('Cannot launch browser during shutdown');
    }
    if (this.browser?.isConnected()) return this.browser;
    if (!this.browserPromise) {
      this.browserPromise = chromium
        .launch()
        .then((b) => {
          this.browser = b;
          this.browserPromise = null;
          return b;
        })
        .catch((err) => {
          this.browserPromise = null;
          throw err;
        });
    }
    return this.browserPromise;
  }

  async process(job: Job<any, any, string>): Promise<any> {
    this.logger.log(`Processing job ${job.id} for URL: ${job.data.url}`);

    const source = await this.sourceRepository.findOne({
      where: { id: job.data.sourceId },
    });
    if (!source) {
      this.logger.error(`Source not found: ${job.data.sourceId}`);
      return;
    }

    const { etag, lastModified } = source;

    // Hard ceiling for the whole job so a hung page / script cannot pin a
    // worker slot. On timeout we abort: `run()` observes the signal and its
    // in-flight Playwright/HTTP work is torn down.
    const ac = new AbortController();
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        ac.abort();
        reject(new Error(`Job ${job.id} timed out after ${JOB_TIMEOUT_MS}ms`));
      }, JOB_TIMEOUT_MS);
    });

    const savedArticles: Article[] = [];
    let postHooksDispatched = false;

    // The work promise MUST always carry a handler: once a timeout has been
    // reported to BullMQ, a later rejection here would otherwise crash the
    // process as an unhandledRejection.
    const work = this.run(job, source, ac.signal, savedArticles);
    work.catch(() => undefined);

    try {
      const newArticles = await Promise.race([work, timeoutPromise]);
      if (timedOut) {
        throw new Error(`Job ${job.id} timed out after ${JOB_TIMEOUT_MS}ms`);
      }
      await this.runPostSaveHooks(newArticles, source);
      postHooksDispatched = true;
      await this.calculateNextFetch(source, newArticles.length > 0);
      if (source.etag !== etag || source.lastModified !== lastModified) {
        // Last step on purpose: validators stored by a run that then fails
        // would turn every later fetch into a 304 and lose its articles. The
        // criteria skip a source whose feed was edited while this job ran.
        await this.sourceRepository.update(
          {
            id: source.id,
            url: source.url,
            deliveryMode: source.deliveryMode,
          },
          { etag: source.etag, lastModified: source.lastModified },
        );
      }
      if (source.lastError) {
        source.lastError = null;
        source.lastErrorAt = null;
        await this.sourceRepository.update(source.id, {
          lastError: null,
          lastErrorAt: null,
        });
      }
      return { newArticles: newArticles.length };
    } catch (error) {
      if (timedOut) {
        // Wait briefly for in-flight abort to settle so saved articles can be harvested
        let settleTimer: NodeJS.Timeout | undefined;
        await Promise.race([
          work.catch(() => undefined),
          new Promise((resolve) => {
            settleTimer = setTimeout(resolve, 2500);
          }),
        ]);
        if (settleTimer) clearTimeout(settleTimer);
      }

      // Dispatch webhooks/alerts for any articles saved before timeout or failure
      // so notifications are not permanently lost when subsequent retries deduplicate them.
      if (!postHooksDispatched && savedArticles.length > 0) {
        try {
          await this.runPostSaveHooks(savedArticles, source);
          postHooksDispatched = true;
        } catch (webhookErr) {
          this.logger.error(
            'Failed to run post-save hooks for partially saved articles',
            webhookErr as Error,
          );
        }
      }

      const errorMessage = timedOut
        ? `Job ${job.id} timed out after ${JOB_TIMEOUT_MS}ms`
        : error instanceof Error
          ? error.message
          : String(error);

      if (timedOut) {
        this.logger.error(errorMessage);
      } else {
        this.logger.error(`Error scraping ${job.data.url}`, error as Error);
      }

      const attempts = job.opts?.attempts ?? 1;
      const attemptsMade = job.attemptsMade ?? 0;
      const isFinalAttempt = attemptsMade + 1 >= attempts;
      await this.handleFetchFailure(source, errorMessage, isFinalAttempt);

      if (timedOut) {
        throw new Error(errorMessage, { cause: error });
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async runPostSaveHooks(
    articles: Article[],
    source: Source,
  ): Promise<void> {
    if (articles.length === 0) return;
    await this.enqueueIntelligence(articles, source);

    const subscriptions = (
      await this.subscriptionRepository.find({
        where: { source: { id: source.id } },
        relations: { user: true },
      })
    ).filter((s) => !(s as any).isPaused);

    await this.dispatchWebhooks(articles, source, subscriptions);
    await this.evaluateAlertsAndNotifications(articles, source, subscriptions);
  }

  private async run(
    job: Job<any, any, string>,
    source: Source,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    // SSRF: authoritative check right before we touch the network.
    await assertUrlAllowed(job.data.url, this.allowedHosts);

    if (source.type === SourceType.RSS) {
      return this.processRss(job.data.url, source, signal, savedArticles);
    }
    if ((source.type as string) === 'API') {
      return this.processApi(job.data.url, source, signal, savedArticles);
    }
    return this.processScrape(job, source, signal, savedArticles);
  }

  // ---------------------------------------------------------------- RSS -----

  private async processRss(
    url: string,
    source: Source,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    const res = await safeFetch(
      url,
      {
        headers: {
          accept: 'application/rss+xml, application/xml, text/xml, */*',
          ...(source.etag && { 'If-None-Match': source.etag }),
          ...(source.lastModified && {
            'If-Modified-Since': source.lastModified,
          }),
        },
        // By default fetch marks a request with validators `no-cache`, and some
        // servers (Express) then never answer 304. This mode sends `max-age=0`.
        ...((source.etag || source.lastModified) && { cache: 'no-cache' }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(NAV_TIMEOUT_MS)]),
      },
      this.allowedHosts,
    );
    // safeFetch strips the validators on a redirect, so only an answer from the
    // requested URL can be a 304 to them. Response.url has no fragment.
    const requested = new URL(url);
    requested.hash = '';
    const redirected = res.url !== requested.href;
    if (
      res.status === 304 &&
      !redirected &&
      (source.etag || source.lastModified)
    ) {
      await res.body?.cancel();
      return [];
    }
    if (!res.ok) throw new Error(`Feed ${url} responded ${res.status}`);

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > FEED_BYTES_MAX) {
      throw new Error(`Feed ${url} exceeds ${FEED_BYTES_MAX} bytes`);
    }

    // Only in memory here; process() persists them once the run succeeded.
    // They describe the URL that answered, which is not the source's after a
    // redirect or when the source was edited while this job was queued.
    const fromSourceUrl = url === source.url && !redirected;
    source.etag = fromSourceUrl
      ? storableValidator(res.headers.get('etag'))
      : null;
    source.lastModified = fromSourceUrl
      ? storableValidator(res.headers.get('last-modified'))
      : null;

    const deliveryMode = this.resolveDeliveryMode(source);
    if (deliveryMode === 'NOTICE') {
      // NOTICE: do NOT parse, store, or group individual items.
      return this.handleNoticeSnapshot(
        source,
        url,
        sha256Hex(buf),
        savedArticles,
      );
    }

    const feed = await this.rssParser.parseString(buf.toString('utf8'));
    const maxCap = deliveryMode === 'DIGEST' ? MAX_DIGEST_ITEMS : MAX_ITEMS;
    const items = newestFirst(feed.items || []).slice(0, maxCap);

    const links = items
      .map((i) => i.link)
      .filter(
        (link): link is string =>
          typeof link === 'string' && link.length > 0 && link.length <= URL_MAX,
      );

    const existingUrls = await this.loadExistingUrlSet(
      links,
      source,
      deliveryMode === 'DIGEST',
    );

    if (deliveryMode === 'DIGEST') {
      const batchItems: CollectedItem[] = [];
      for (const item of items) {
        if (!item.link || item.link.length > URL_MAX) continue;
        if (existingUrls.has(item.link.toLowerCase())) continue;
        existingUrls.add(item.link.toLowerCase());

        const anyItem = item as any;
        const rawContent = anyItem['content:encoded'] || item.content || '';
        const strippedContent = stripTags(String(rawContent)).trim();
        const now = new Date();
        const parsedDate = item.pubDate ? new Date(item.pubDate) : null;
        let publishedAt =
          parsedDate && Number.isFinite(parsedDate.getTime())
            ? parsedDate
            : now;
        if (publishedAt > now) publishedAt = now;

        batchItems.push({
          title: clamp(item.title, TITLE_MAX) || 'Untitled',
          url: item.link,
          content: clamp(item.contentSnippet || strippedContent, CONTENT_MAX),
          imageUrl: sanitizeImageUrl(
            this.extractRssImage(anyItem, rawContent),
            item.link,
          ),
          publishedAt,
          meta: { publishedAt: publishedAt.toISOString() },
        });
      }
      return this.saveDigestArticle(source, url, batchItems, savedArticles);
    }

    const created: Article[] = [];
    let ogBudget = OG_FETCH_MAX;

    for (const item of items) {
      if (signal.aborted) {
        this.logger.warn(`RSS fetch for ${source.url} aborted`);
        break;
      }
      if (!item.link) continue;
      if (item.link.length > URL_MAX) {
        this.logger.warn(
          `Skipping item with link exceeding ${URL_MAX} characters (${item.link.length}): ${item.link.slice(0, 100)}`,
        );
        continue;
      }
      if (existingUrls.has(item.link.toLowerCase())) continue;
      existingUrls.add(item.link.toLowerCase());

      const anyItem = item as any;
      let ytDescription = '';
      const mediaDesc = anyItem.mediaGroup?.['media:description'];
      if (mediaDesc) {
        if (Array.isArray(mediaDesc)) {
          ytDescription =
            typeof mediaDesc[0] === 'string'
              ? mediaDesc[0]
              : (mediaDesc[0]?._ ?? '');
        } else if (typeof mediaDesc === 'string') {
          ytDescription = mediaDesc;
        }
      }

      const rawContent =
        anyItem['content:encoded'] || item.content || ytDescription || '';
      const strippedContent = stripTags(String(rawContent)).trim();

      const article = new Article();
      article.title = clamp(item.title, TITLE_MAX) || 'Untitled';
      article.url = item.link;
      article.content = clamp(
        item.contentSnippet || strippedContent,
        CONTENT_MAX,
      );
      let imageUrl = sanitizeImageUrl(
        this.extractRssImage(anyItem, rawContent),
        item.link,
      );
      // The feed only gave us a thumbnail (or nothing) — the article page's
      // og:image is almost always the full-size hero the site itself shows.
      if (looksLikeThumbnail(imageUrl) && ogBudget > 0) {
        ogBudget--;
        const og = await this.fetchOgImage(item.link, signal);
        if (og) imageUrl = og;
      }
      article.imageUrl = imageUrl;

      const now = new Date();
      const parsedDate = item.pubDate ? new Date(item.pubDate) : null;
      let publishedAt =
        parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate : now;
      if (publishedAt > now) {
        publishedAt = now;
      }
      article.publishedAt = publishedAt;
      article.source = source;

      if (signal.aborted) {
        this.logger.warn(`RSS fetch for ${source.url} aborted before save`);
        break;
      }

      const saved = await this.saveArticle(article, source);
      if (saved) {
        created.push(saved);
        savedArticles?.push(saved);
      }
    }

    this.logger.log(
      `RSS ${source.url}: ${created.length} new of ${items.length} items`,
    );
    return created;
  }

  private extractRssImage(anyItem: any, rawContent: string): string | null {
    if (
      anyItem.enclosure?.url &&
      typeof anyItem.enclosure.type === 'string' &&
      anyItem.enclosure.type.startsWith('image/')
    ) {
      return anyItem.enclosure.url;
    }
    // Prefer full-resolution `media:content` (largest declared width) over a
    // `media:thumbnail`, which feeds tend to cap at ~150px.
    return (
      pickLargestMedia(anyItem.mediaGroup?.['media:content']) ??
      pickLargestMedia(anyItem.mediaContent) ??
      pickLargestImgFromHtml(rawContent) ??
      anyItem.mediaGroup?.['media:thumbnail']?.[0]?.$?.url ??
      anyItem.mediaThumbnail?.[0]?.$?.url ??
      null
    );
  }

  // ---------------------------------------------------------------- API -----

  private async processApi(
    url: string,
    source: Source,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    const apiConfig: ApiConfig = ((source as any).apiConfig ?? {}) as ApiConfig;
    const method = apiConfig.method?.toUpperCase() === 'POST' ? 'POST' : 'GET';
    const headers: Record<string, string> = {
      accept: 'application/json, */*',
      ...resolveApiHeaders(apiConfig.headers),
    };

    let body: string | undefined;
    if (
      method === 'POST' &&
      apiConfig.body !== undefined &&
      apiConfig.body !== null
    ) {
      body =
        typeof apiConfig.body === 'string'
          ? apiConfig.body
          : JSON.stringify(apiConfig.body);
      const hasContentType = Object.keys(headers).some(
        (k) => k.toLowerCase() === 'content-type',
      );
      if (!hasContentType) {
        headers['content-type'] = 'application/json';
      }
    }

    const res = await safeFetch(
      url,
      {
        method,
        headers,
        body,
        signal: AbortSignal.any([signal, AbortSignal.timeout(NAV_TIMEOUT_MS)]),
      },
      this.allowedHosts,
    );
    if (!res.ok) {
      throw new Error(`API ${url} responded ${res.status}`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > FEED_BYTES_MAX) {
      throw new Error(`API ${url} exceeds ${FEED_BYTES_MAX} bytes`);
    }

    const deliveryMode = this.resolveDeliveryMode(source);
    if (deliveryMode === 'NOTICE') {
      return this.handleNoticeSnapshot(
        source,
        url,
        sha256Hex(buf),
        savedArticles,
      );
    }

    let json: unknown;
    try {
      json = JSON.parse(buf.toString('utf8'));
    } catch (err) {
      throw new Error(
        `API ${url} returned invalid JSON: ${(err as Error).message}`,
        { cause: err },
      );
    }

    const rawItems = getByDotPath(json, apiConfig.itemsPath);
    if (!Array.isArray(rawItems)) {
      this.logger.warn(
        `API ${url}: itemsPath "${apiConfig.itemsPath ?? ''}" did not resolve to an array`,
      );
      return [];
    }

    const origin = new URL(url).origin;
    const maxCap = deliveryMode === 'DIGEST' ? MAX_DIGEST_ITEMS : MAX_ITEMS;
    const sliced = rawItems.slice(0, maxCap);
    const now = new Date();
    const candidates: CollectedItem[] = [];

    for (let i = 0; i < sliced.length; i++) {
      const entry = sliced[i];
      if (!entry || typeof entry !== 'object') continue;

      const rawTitle = getByDotPath(entry, apiConfig.titlePath ?? 'title');
      const title = clamp(toScalarString(rawTitle), TITLE_MAX);

      let rawUrl: unknown = apiConfig.urlPath
        ? getByDotPath(entry, apiConfig.urlPath)
        : (getByDotPath(entry, 'url') ?? getByDotPath(entry, 'link'));
      if ((!rawUrl || typeof rawUrl !== 'string') && apiConfig.urlTemplate) {
        rawUrl = interpolateUrlTemplate(
          apiConfig.urlTemplate,
          entry,
          apiConfig.idPath,
        );
      }

      const resolvedUrl = resolveMaybeRelative(
        typeof rawUrl === 'string' ? rawUrl : null,
        origin,
      );
      if (
        !resolvedUrl ||
        !isHttpUrl(resolvedUrl) ||
        resolvedUrl.length > URL_MAX
      ) {
        continue;
      }

      const rawContent = apiConfig.contentPath
        ? getByDotPath(entry, apiConfig.contentPath)
        : (getByDotPath(entry, 'content') ??
          getByDotPath(entry, 'description'));
      const content = clamp(stripTags(toScalarString(rawContent)), CONTENT_MAX);

      const rawImage = apiConfig.imagePath
        ? getByDotPath(entry, apiConfig.imagePath)
        : (getByDotPath(entry, 'imageUrl') ?? getByDotPath(entry, 'image'));
      const imageUrl = sanitizeImageUrl(
        typeof rawImage === 'string' ? rawImage : null,
        origin,
      );

      const rawDate = apiConfig.datePath
        ? getByDotPath(entry, apiConfig.datePath)
        : (getByDotPath(entry, 'publishedAt') ??
          getByDotPath(entry, 'created_at'));
      let publishedAt =
        parseDateValue(rawDate) ?? new Date(now.getTime() - i * 1000);
      if (publishedAt > now) publishedAt = now;

      const rawId = apiConfig.idPath
        ? getByDotPath(entry, apiConfig.idPath)
        : entry.id;

      candidates.push({
        title: title || 'Untitled',
        url: resolvedUrl,
        content,
        imageUrl,
        publishedAt,
        meta: {
          ...(rawId !== undefined && rawId !== null
            ? { id: String(rawId) }
            : {}),
          publishedAt: publishedAt.toISOString(),
          ...(imageUrl ? { imageUrl } : {}),
        },
      });
    }

    return this.persistCollectedItems(
      source,
      url,
      candidates,
      deliveryMode,
      signal,
      savedArticles,
    );
  }

  // ------------------------------------------------------------- SCRAPE -----

  private async processScrape(
    job: Job<any, any, string>,
    source: Source,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    const deliveryMode = this.resolveDeliveryMode(source);
    const useScript = Boolean(source.selectors?.script);

    // Only private sources in non-script modes get the authenticated session;
    // public sources never get a storage state, and arbitrary JS never does.
    let storageState: any;
    if (source.isPrivate && !useScript) {
      let rawState = job.data.authStorageState;
      if (!rawState) {
        const sub = await this.subscriptionRepository.findOne({
          where: { source: { id: source.id } },
        });
        rawState = sub?.authStorageState;
      }
      if (rawState) {
        try {
          storageState = JSON.parse(decryptSecret(rawState));
        } catch (e) {
          this.logger.warn(
            `Ignoring unreadable authStorageState for job ${job.id}: ${(e as Error).message}`,
          );
        }
      }
    }

    const browser = await this.getBrowser();
    const context = await browser.newContext({
      serviceWorkers: 'block',
      ...(storageState ? { storageState } : {}),
    });
    context.setDefaultTimeout(NAV_TIMEOUT_MS);

    // If the job's hard timeout fires, tear the context down now so any
    // in-flight page.* call rejects promptly instead of lingering.
    const onAbort = () => void context.close().catch(() => undefined);
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      const page = await context.newPage();
      const response = await page
        .goto(job.data.url, {
          waitUntil: 'domcontentloaded',
          timeout: NAV_TIMEOUT_MS,
        })
        .catch((e) => {
          throw new Error(`Navigation to ${job.data.url} failed: ${e.message}`);
        });
      if (response && !response.ok() && response.status() >= 400) {
        throw new Error(`${job.data.url} responded ${response.status()}`);
      }

      if (deliveryMode === 'NOTICE') {
        // NOTICE: lightweight content hash of target selector or body without parsing items.
        const snapshotText = await this.readNoticePageContent(page, source);
        return await this.handleNoticeSnapshot(
          source,
          job.data.url,
          sha256Hex(snapshotText),
          savedArticles,
        );
      }

      const origin = new URL(job.data.url).origin;

      if (useScript) {
        return await this.runCustomScript(
          page,
          source,
          job.data.url,
          origin,
          deliveryMode,
          signal,
          savedArticles,
        );
      }
      if (source.selectors?.item) {
        return await this.runItemSelectors(
          page,
          source,
          job.data.url,
          origin,
          deliveryMode,
          signal,
          savedArticles,
        );
      }
      return await this.runSingleItem(
        page,
        source,
        job.data.url,
        origin,
        deliveryMode,
        signal,
        savedArticles,
      );
    } finally {
      signal.removeEventListener('abort', onAbort);
      await context.close().catch(() => undefined);
    }
  }

  private async readNoticePageContent(
    page: import('playwright').Page,
    source: Source,
  ): Promise<string> {
    const selector =
      source.selectors?.item || source.selectors?.content || null;
    if (selector && typeof page.$$ === 'function') {
      const { selector: css } = parseSelectorWithAttr(selector);
      if (css) {
        const els = await page.$$(css);
        if (els.length > 0) {
          const texts: string[] = [];
          for (const el of els) {
            texts.push((await el.innerText().catch(() => '')) || '');
          }
          const combined = texts.join('\n').trim();
          if (combined) return combined;
        }
      }
    }
    if (typeof page.evaluate === 'function') {
      const bodyText = await page
        .evaluate(() => (globalThis as any).document?.body?.innerText ?? '')
        .catch(() => '');
      if (bodyText) return String(bodyText);
    }
    if (typeof page.content === 'function') {
      return await page.content();
    }
    return (await page.title().catch(() => '')) || '';
  }

  private async runCustomScript(
    page: import('playwright').Page,
    source: Source,
    url: string,
    origin: string,
    deliveryMode: DeliveryMode,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    let results: any[];
    try {
      const evaluation = page.evaluate(
        `(async () => { ${source.selectors.script} })()`,
      );
      // Keep a handler on the orphan so a late rejection (script error / page
      // closed after the timeout won) never becomes an unhandledRejection.
      evaluation.catch(() => undefined);
      let scriptTimer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        scriptTimer = setTimeout(
          () => reject(new Error('custom script timeout')),
          SCRIPT_TIMEOUT_MS,
        );
      });
      try {
        results = (await Promise.race([evaluation, timeout])) as any[];
      } finally {
        if (scriptTimer) clearTimeout(scriptTimer);
      }
    } catch (err) {
      this.logger.error(`Custom script failed on ${url}`, err as Error);
      return [];
    }
    if (!Array.isArray(results)) {
      this.logger.warn(
        `Custom script did not return an array (${typeof results})`,
      );
      return [];
    }

    const maxCap = deliveryMode === 'DIGEST' ? MAX_DIGEST_ITEMS : MAX_ITEMS;
    const items = results.slice(0, maxCap);
    const candidates: CollectedItem[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (typeof item?.url !== 'string' || typeof item?.title !== 'string') {
        continue;
      }
      const itemUrl = resolveMaybeRelative(item.url, origin);
      if (!itemUrl || !isHttpUrl(itemUrl)) continue;
      if (itemUrl.length > URL_MAX) {
        this.logger.warn(
          `Skipping item with link exceeding ${URL_MAX} characters (${itemUrl.length}): ${itemUrl.slice(0, 100)}`,
        );
        continue;
      }

      const parsed = item.date ? new Date(item.date).getTime() : Date.now();
      const publishedAt = new Date(
        (Number.isFinite(parsed) ? parsed : Date.now()) - i * 1000,
      );

      candidates.push({
        title: clamp(item.title, TITLE_MAX),
        url: itemUrl,
        content: clamp(item.content, CONTENT_MAX),
        imageUrl: sanitizeImageUrl(item.imageUrl, origin),
        publishedAt,
        meta: { publishedAt: publishedAt.toISOString() },
      });
    }

    return this.persistCollectedItems(
      source,
      url,
      candidates,
      deliveryMode,
      signal,
      savedArticles,
    );
  }

  private async runItemSelectors(
    page: import('playwright').Page,
    source: Source,
    url: string,
    origin: string,
    deliveryMode: DeliveryMode,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    await page
      .waitForSelector(source.selectors.item, { timeout: 15_000 })
      .catch(() => undefined);
    const maxCap = deliveryMode === 'DIGEST' ? MAX_DIGEST_ITEMS : MAX_ITEMS;
    const elements = (await page.$$(source.selectors.item)).slice(0, maxCap);

    const selectors = source.selectors ?? {};
    const linkSelector: string | undefined = selectors.link || selectors.url;
    const imageSelector: string | undefined =
      selectors.image || selectors.imageUrl;
    const dateSelector: string | undefined = selectors.date;

    const candidates: CollectedItem[] = [];
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      let title = 'Untitled';
      let content = '';
      let image: string | null = null;
      let itemUrl = url;
      let publishedAt = new Date(Date.now() - i * 1000);

      if (selectors.title) {
        const val = await this.extractElementValue(el, selectors.title, 'text');
        if (val) title = clamp(val, TITLE_MAX) || title;
      }
      if (linkSelector) {
        const href = await this.extractElementValue(el, linkSelector, 'href');
        if (href && isUrlTooLong(href)) continue;
        const resolved = resolveMaybeRelative(href, origin);
        if (resolved) itemUrl = resolved;
      }
      if (selectors.content) {
        const val = await this.extractElementValue(
          el,
          selectors.content,
          'text',
        );
        if (val) content = clamp(val, CONTENT_MAX);
      }
      if (imageSelector) {
        const imgRaw = await this.extractElementValue(
          el,
          imageSelector,
          'image',
        );
        if (imgRaw) image = sanitizeImageUrl(imgRaw, origin);
      }
      if (dateSelector) {
        const dateRaw = await this.extractElementValue(
          el,
          dateSelector,
          'date',
        );
        const parsed = parseDateValue(dateRaw);
        if (parsed) {
          publishedAt = parsed > new Date() ? new Date() : parsed;
        }
      }

      if (!isHttpUrl(itemUrl)) continue;
      if (itemUrl.length > URL_MAX) {
        this.logger.warn(
          `Skipping item with link exceeding ${URL_MAX} characters (${itemUrl.length}): ${itemUrl.slice(0, 100)}`,
        );
        continue;
      }

      candidates.push({
        title,
        url: itemUrl,
        content,
        imageUrl: image,
        publishedAt,
        meta: {
          publishedAt: publishedAt.toISOString(),
          ...(image ? { imageUrl: image } : {}),
        },
      });
    }

    return this.persistCollectedItems(
      source,
      url,
      candidates,
      deliveryMode,
      signal,
      savedArticles,
    );
  }

  private async runSingleItem(
    page: import('playwright').Page,
    source: Source,
    url: string,
    origin: string,
    deliveryMode: DeliveryMode,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    let title = clamp(await page.title(), TITLE_MAX) || 'Untitled';
    let content = '';
    let image: string | null = null;
    let itemUrl = url;
    let publishedAt = new Date();

    const selectors = source.selectors;
    if (selectors) {
      const linkSelector: string | undefined = selectors.link || selectors.url;
      const imageSelector: string | undefined =
        selectors.image || selectors.imageUrl;

      if (selectors.title) {
        const val = await this.extractElementValue(
          page,
          selectors.title,
          'text',
        );
        if (val) title = clamp(val, TITLE_MAX) || title;
      }
      if (linkSelector) {
        const href = await this.extractElementValue(page, linkSelector, 'href');
        if (href && isUrlTooLong(href)) return [];
        const resolved = resolveMaybeRelative(href, origin);
        if (resolved) itemUrl = resolved;
      }
      if (selectors.content) {
        const val = await this.extractElementValue(
          page,
          selectors.content,
          'text',
        );
        if (val) content = clamp(val, CONTENT_MAX);
      }
      if (imageSelector) {
        const imgRaw = await this.extractElementValue(
          page,
          imageSelector,
          'image',
        );
        if (imgRaw) image = sanitizeImageUrl(imgRaw, origin);
      }
      if (selectors.date) {
        const dateRaw = await this.extractElementValue(
          page,
          selectors.date,
          'date',
        );
        const parsed = parseDateValue(dateRaw);
        if (parsed) {
          publishedAt = parsed > new Date() ? new Date() : parsed;
        }
      }
    }

    // Fall back to the page's social-share image — usually a full-size asset.
    if (!image) {
      const og = await page.$(
        'meta[property="og:image"], meta[name="og:image"], meta[name="twitter:image"], meta[property="twitter:image"]',
      );
      if (og)
        image = sanitizeImageUrl(await og.getAttribute('content'), origin);
    }

    if (!isHttpUrl(itemUrl)) return [];
    if (itemUrl.length > URL_MAX) {
      this.logger.warn(
        `Skipping item with link exceeding ${URL_MAX} characters (${itemUrl.length}): ${itemUrl.slice(0, 100)}`,
      );
      return [];
    }

    return this.persistCollectedItems(
      source,
      url,
      [
        {
          title,
          url: itemUrl,
          content,
          imageUrl: image,
          publishedAt,
          meta: { publishedAt: publishedAt.toISOString() },
        },
      ],
      deliveryMode,
      signal,
      savedArticles,
    );
  }

  // ------------------------------------------------------------- helpers ----

  private async extractElementValue(
    root: {
      $(selector: string): Promise<any>;
      getAttribute?: (...args: any[]) => Promise<string | null>;
      innerText?: (...args: any[]) => Promise<string>;
    },
    rawSelector: string,
    mode: 'text' | 'href' | 'image' | 'date',
  ): Promise<string | null> {
    const { selector, attr } = parseSelectorWithAttr(rawSelector);
    const el = selector ? await root.$(selector) : root;
    if (!el) return null;

    if (attr) {
      if (
        typeof el.getAttribute === 'function' &&
        (selector || el.getAttribute.length <= 1)
      ) {
        return await el.getAttribute(attr);
      }
      return null;
    }

    if (mode === 'href') {
      return (
        (await el.getAttribute?.('href')) ?? (await el.innerText?.()) ?? null
      );
    }
    if (mode === 'image') {
      return await this.readImageAttr(el);
    }
    if (mode === 'date') {
      return (
        (await el.getAttribute?.('datetime')) ??
        (await el.innerText?.()) ??
        null
      );
    }
    return (await el.innerText?.()) ?? null;
  }

  private async loadExistingUrlSet(
    links: string[],
    source: Source,
    includePreviousDigests: boolean,
  ): Promise<Set<string>> {
    const existingArticles =
      links.length > 0
        ? await this.articleRepository.find({
            where: {
              url: In(links),
              source: { id: source.id },
            },
            select: { url: true },
          })
        : [];
    const existingUrls = new Set(
      existingArticles.map((a) => a.url.toLowerCase()),
    );

    // Read after the articles: retention moves a row from one table to the other
    // in one transaction, so in this order a URL is always found in one of them.
    const deletedArticles =
      links.length > 0
        ? await findOptionalRepository<DeletedArticle>(
            this.dataSource,
            'DeletedArticle',
            'deleted_article',
          )?.find({
            where: { url: In(links), source: { id: source.id } },
            select: { url: true },
          })
        : [];
    for (const deleted of deletedArticles ?? []) {
      existingUrls.add(deleted.url.toLowerCase());
    }

    if (includePreviousDigests) {
      try {
        const recentDigests = await this.articleRepository.find({
          where: {
            source: { id: source.id },
            kind: 'DIGEST' as any,
          },
          order: { publishedAt: 'DESC' },
          take: 20,
        });
        for (const d of recentDigests) {
          const items = (d as any).batchItems;
          if (!Array.isArray(items)) continue;
          for (const item of items) {
            if (typeof item?.url === 'string') {
              existingUrls.add(item.url.toLowerCase());
            }
          }
        }
      } catch {
        /* ignore if mock or legacy schema */
      }
    }

    return existingUrls;
  }

  private async persistCollectedItems(
    source: Source,
    sourceUrl: string,
    candidates: CollectedItem[],
    deliveryMode: DeliveryMode,
    signal: AbortSignal,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    if (candidates.length === 0) return [];

    const links = candidates.map((c) => c.url);
    const existingUrls = await this.loadExistingUrlSet(
      links,
      source,
      deliveryMode === 'DIGEST',
    );

    const freshItems: CollectedItem[] = [];
    for (const item of candidates) {
      const lower = item.url.toLowerCase();
      if (existingUrls.has(lower)) continue;
      existingUrls.add(lower);
      freshItems.push(item);
    }

    if (freshItems.length === 0) return [];

    if (deliveryMode === 'DIGEST') {
      return this.saveDigestArticle(
        source,
        sourceUrl,
        freshItems.slice(0, MAX_DIGEST_ITEMS),
        savedArticles,
      );
    }

    const created: Article[] = [];
    for (const item of freshItems.slice(0, MAX_ITEMS)) {
      if (signal.aborted) break;

      const article = new Article() as any;
      article.kind = 'ARTICLE';
      article.title = item.title;
      article.url = item.url;
      article.content = item.content;
      article.imageUrl = item.imageUrl;
      article.publishedAt = item.publishedAt;
      article.source = source;

      const saved = await this.saveArticle(article, source);
      if (saved) {
        created.push(saved);
        savedArticles?.push(saved);
      }
    }
    return created;
  }

  private async saveDigestArticle(
    source: Source,
    sourceUrl: string,
    items: CollectedItem[],
    savedArticles?: Article[],
  ): Promise<Article[]> {
    const capped = items.slice(0, MAX_DIGEST_ITEMS);
    if (capped.length === 0) return [];

    const batchItems = capped.map((i) => ({
      title: i.title,
      url: i.url,
      meta: i.meta ?? {},
    }));

    const article = new Article() as any;
    article.kind = 'DIGEST';
    article.title = clamp(
      `${source.name || 'Source'} · ${batchItems.length} new items`,
      TITLE_MAX,
    );
    const base = source.url || sourceUrl;
    const suffix = `#digest-${Date.now()}`;
    article.url =
      base.length + suffix.length <= URL_MAX ? `${base}${suffix}` : base;
    article.content = clamp(
      batchItems
        .slice(0, 5)
        .map((i) => i.title)
        .join(' · '),
      CONTENT_MAX,
    );
    article.batchItems = batchItems;
    article.imageUrl = capped.find((i) => i.imageUrl)?.imageUrl ?? null;
    article.publishedAt = new Date();
    article.source = source;

    const saved = await this.saveArticle(article, source);
    if (saved) {
      savedArticles?.push(saved);
      return [saved];
    }
    return [];
  }

  private async handleNoticeSnapshot(
    source: Source,
    sourceUrl: string,
    newHash: string,
    savedArticles?: Article[],
  ): Promise<Article[]> {
    const prevHash = (source as any).lastSnapshotHash ?? null;
    if (prevHash === newHash) {
      return [];
    }

    (source as any).lastSnapshotHash = newHash;
    await this.sourceRepository.update(source.id, {
      lastSnapshotHash: newHash,
    });

    const article = new Article() as any;
    article.kind = 'NOTICE';
    article.title = clamp(
      `New updates detected on ${source.name || sourceUrl}`,
      TITLE_MAX,
    );
    article.url = source.url || sourceUrl;
    article.content =
      'Page content changed since last check. Individual items were not scraped or grouped.';
    article.imageUrl = null;
    article.publishedAt = new Date();
    article.source = source;

    const saved = await this.saveArticle(article, source);
    if (saved) {
      savedArticles?.push(saved);
      return [saved];
    }
    return [];
  }

  /**
   * Read the best image URL off a scraped element: the largest `srcset`
   * candidate wins, then `src`, then common lazy-load attributes, then a
   * `<meta content>` value.
   */
  private async readImageAttr(el: {
    getAttribute(name: string): Promise<string | null>;
  }): Promise<string | null> {
    return (
      largestFromSrcset(await el.getAttribute('srcset')) ||
      (await el.getAttribute('src')) ||
      (await el.getAttribute('data-src')) ||
      (await el.getAttribute('data-original')) ||
      (await el.getAttribute('data-lazy-src')) ||
      (await el.getAttribute('content'))
    );
  }

  /**
   * Fetch just the `<head>` of an article page and read its social-share image
   * (`og:image` / `twitter:image`). Bounded: capped byte read, short timeout,
   * SSRF-guarded, and rate-limited by the caller's per-run budget.
   */
  private async fetchOgImage(
    pageUrl: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    try {
      await assertUrlAllowed(pageUrl, this.allowedHosts);
      const res = await safeFetch(
        pageUrl,
        {
          headers: { accept: 'text/html,application/xhtml+xml' },
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(OG_FETCH_TIMEOUT_MS),
          ]),
        },
        this.allowedHosts,
      );
      if (!res.ok) return null;

      const buf = Buffer.from(await res.arrayBuffer());
      const html = buf.subarray(0, OG_HTML_SCAN_BYTES).toString('utf8');
      const raw = readSocialImage(html);
      return raw ? sanitizeImageUrl(raw, pageUrl) : null;
    } catch {
      return null;
    }
  }

  /** Insert one article, tolerating the (source,url) unique constraint under races. */
  private async saveArticle(
    article: Article,
    source: Source,
  ): Promise<Article | null> {
    if (article.url && article.url.length > URL_MAX) {
      this.logger.warn(
        `Skipping article with URL exceeding ${URL_MAX} characters (${article.url.length}): ${article.url.slice(0, 100)}`,
      );
      return null;
    }
    try {
      return await this.articleRepository.save(article);
    } catch (e: any) {
      if (e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062) return null;
      this.logger.error(
        `Failed to save article ${article.url} for source ${source.id}`,
        e as Error,
      );
      // The run goes on without this item, so the next fetch must be a full one.
      source.etag = null;
      source.lastModified = null;
      return null;
    }
  }

  // ------------------------------------------------ intelligence / alerts ---

  private async enqueueIntelligence(articles: Article[], source: Source) {
    if (!this.intelligenceQueue || articles.length === 0) return;
    for (const article of articles) {
      const kind = (article as any).kind;
      if (kind === 'NOTICE' || kind === 'DIGEST') continue;
      try {
        await this.intelligenceQueue.add('process-article', {
          articleId: article.id,
          sourceId: source.id,
        });
      } catch (err) {
        this.logger.warn(
          `Failed to enqueue intelligence job for article ${article.id}: ${(err as Error).message}`,
        );
      }
    }
  }

  private async evaluateAlertsAndNotifications(
    articles: Article[],
    source: Source,
    subscriptions: Subscription[],
  ) {
    if (articles.length === 0 || subscriptions.length === 0) return;

    const customFeedRepo = findOptionalRepository<any>(
      this.dataSource,
      'CustomFeed',
      'custom_feed',
    );
    const userIds = [
      ...new Set(subscriptions.map((s) => s.user?.id).filter(Boolean)),
    ];
    let allCustomFeeds: any[] = [];
    if (customFeedRepo && userIds.length > 0) {
      try {
        allCustomFeeds = await customFeedRepo
          .createQueryBuilder('cf')
          .leftJoinAndSelect('cf.user', 'user')
          .where('user.id IN (:...userIds)', { userIds })
          .getMany();
      } catch {
        allCustomFeeds = [];
      }
    }

    for (const sub of subscriptions) {
      const userId = sub.user?.id;
      if (!userId) continue;

      const userFeeds = allCustomFeeds.filter((cf) => cf.user?.id === userId);
      const matchingFeeds = userFeeds.filter((cf) =>
        customFeedMatchesSubscription(cf, sub),
      );
      const customFeedIds = matchingFeeds.map((cf) => cf.id);

      for (const article of articles) {
        if (!matchesSubscriptionFilter(sub, article)) continue;
        const kind: string = (article as any).kind ?? 'ARTICLE';

        if (kind !== 'NOTICE' && this.alertsService) {
          await this.alertsService.evaluateForArticle(userId, article, {
            sourceId: source.id,
            sourceName: source.name,
            tags: sub.tags,
            customFeedIds,
          });
        }

        const shouldNotify = this.shouldCreateInAppNotification(
          kind,
          matchingFeeds,
        );
        if (shouldNotify && this.alertsService) {
          const notifKind =
            kind === 'DIGEST'
              ? 'DIGEST'
              : kind === 'NOTICE'
                ? 'NOTICE'
                : 'FEED';
          await this.alertsService.createNotification(userId, {
            kind: notifKind,
            title: article.title,
            body: article.content?.slice(0, 280) || null,
            url: article.url,
            sourceName: source.name,
          });
        }
      }
    }
  }

  private shouldCreateInAppNotification(
    articleKind: string,
    matchingFeeds: any[],
  ): boolean {
    if (matchingFeeds.length > 0) {
      if (articleKind === 'ARTICLE') {
        return matchingFeeds.some(
          (cf) => cf.notifyEnabled && cf.notifyMode === 'INSTANT',
        );
      }
      return matchingFeeds.some(
        (cf) => cf.notifyEnabled && cf.notifyMode !== 'ALERTS_ONLY',
      );
    }
    return articleKind === 'NOTICE' || articleKind === 'DIGEST';
  }

  // ---------------------------------------------------------- webhooks ------

  private async dispatchWebhooks(
    articles: Article[],
    source: Source,
    subscriptions?: Subscription[],
  ) {
    if (articles.length === 0) return;

    const activeSubs =
      subscriptions ??
      (
        await this.subscriptionRepository.find({
          where: { source: { id: source.id } },
          relations: { user: true },
        })
      ).filter((s) => !(s as any).isPaused);
    const userIds = [...new Set(activeSubs.map((s) => s.user.id))];
    if (userIds.length === 0) return;

    const webhooks = await this.webhookRepository
      .createQueryBuilder('webhook')
      .leftJoinAndSelect('webhook.user', 'user')
      .where('webhook.isActive = :active', { active: true })
      .andWhere('user.id IN (:...userIds)', { userIds })
      .getMany();
    if (webhooks.length === 0) return;

    for (const article of articles) {
      for (const webhook of webhooks) {
        const userSub = activeSubs.find((s) => s.user.id === webhook.user.id);
        if (!userSub) continue;
        if (!this.webhookMatches(webhook, userSub, source)) continue;
        if (!matchesSubscriptionFilter(userSub, article)) continue;

        const payload = this.renderPayload(webhook, article, source);
        if (!payload) continue;

        await this.webhooksQueue.add('dispatch', {
          webhookId: webhook.id,
          targetUrl: webhook.url,
          secret: webhook.secret,
          payload,
        });
      }
    }
  }

  private webhookMatches(
    webhook: Webhook,
    sub: Subscription,
    source: Source,
  ): boolean {
    if (webhook.triggerType === 'ALL') return true;
    if (webhook.triggerType === 'SOURCE') {
      return webhook.triggerValue === source.id;
    }
    if (webhook.triggerType === 'TAG') {
      return Boolean(sub.tags?.includes(webhook.triggerValue));
    }
    return false;
  }

  private renderPayload(
    webhook: Webhook,
    article: Article,
    source: Source,
  ): any | null {
    try {
      return renderWebhookPayload(
        webhook.payloadTemplate,
        article,
        source.name,
      );
    } catch (e) {
      this.logger.error(
        `Invalid payload template for webhook ${webhook.id}`,
        e as Error,
      );
      return null;
    }
  }

  // -------------------------------------------------------- scheduling -----

  private async calculateNextFetch(source: Source, foundNewPosts: boolean) {
    const now = new Date();
    source.lastFetchAt = now;
    source.consecutiveMisses = foundNewPosts
      ? 0
      : (source.consecutiveMisses || 0) + 1;

    const delayMs = await this.computeBackoffDelay(source);
    source.nextFetchAt = new Date(now.getTime() + delayMs);

    await this.sourceRepository.update(source.id, {
      lastFetchAt: source.lastFetchAt,
      consecutiveMisses: source.consecutiveMisses,
      nextFetchAt: source.nextFetchAt,
    });
    this.logger.log(
      `Source ${source.id} next fetch at ${source.nextFetchAt.toISOString()} (misses: ${source.consecutiveMisses})`,
    );
  }

  private async computeBackoffDelay(source: Source): Promise<number> {
    const lastArticles = await this.articleRepository.find({
      where: { source: { id: source.id } },
      order: { publishedAt: 'DESC' },
      take: 10,
    });

    const times = lastArticles
      .map((a) => a.publishedAt?.getTime())
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t));

    const exp = Math.min(source.consecutiveMisses, MAX_BACKOFF_EXP);
    const backoff = 1.5 ** exp;

    let baseMs: number;
    if (times.length >= 2) {
      let total = 0;
      for (let i = 0; i < times.length - 1; i++) {
        total += Math.abs(times[i] - times[i + 1]);
      }
      baseMs = Math.max(total / (times.length - 1), HOUR_MS);
    } else {
      baseMs = 24 * HOUR_MS;
    }

    let delayMs = baseMs * backoff;
    if (!Number.isFinite(delayMs) || delayMs <= 0) delayMs = 24 * HOUR_MS;
    return Math.min(delayMs, MAX_DELAY_MS);
  }

  private async handleFetchFailure(
    source: Source,
    errorMessage: string,
    isFinalAttempt: boolean,
  ) {
    const now = new Date();
    source.lastError = errorMessage;
    source.lastErrorAt = now;

    if (isFinalAttempt) {
      source.consecutiveMisses = (source.consecutiveMisses || 0) + 1;
      const delayMs = await this.computeBackoffDelay(source);
      source.nextFetchAt = new Date(now.getTime() + delayMs);

      await this.sourceRepository.update(source.id, {
        nextFetchAt: source.nextFetchAt,
        consecutiveMisses: source.consecutiveMisses,
        lastError: source.lastError,
        lastErrorAt: source.lastErrorAt,
      });
    } else {
      await this.sourceRepository.update(source.id, {
        lastError: source.lastError,
        lastErrorAt: source.lastErrorAt,
      });
    }
  }
}
