import { tokenizeWords } from './text-utils';

export interface TrendingArticleInput {
  id: string;
  title: string;
  content?: string | null;
  autoTags?: string[] | null;
  sourceId: string;
  publishedAt: Date;
}

export interface TrendingBurstResult {
  term: string;
  zScore: number;
  burstMultiplier: number;
  sourcesCount: number;
  windowHours: number;
  sampleArticleIds: string[];
}

export interface TrendingOptions {
  now?: Date;
  windowHours?: number;
  lookbackDays?: number;
  minZScore?: number;
  minDistinctSources?: number;
  maxResults?: number;
}

const DEFAULT_WINDOW_HOURS = 24;
const DEFAULT_LOOKBACK_DAYS = 30;
const DEFAULT_MIN_Z_SCORE = 3.0;
const DEFAULT_MIN_DISTINCT_SOURCES = 3;
const DEFAULT_MAX_RESULTS = 20;

function extractCandidateTerms(article: TrendingArticleInput): string[] {
  const terms = new Set<string>();
  const titleTokens = tokenizeWords(article.title, {
    removeStopwords: true,
    minLength: 3,
  });
  for (const token of titleTokens) {
    terms.add(token);
  }
  if (Array.isArray(article.autoTags)) {
    for (const tag of article.autoTags) {
      const tokens = tokenizeWords(String(tag), {
        removeStopwords: true,
        minLength: 3,
      });
      for (const token of tokens) {
        terms.add(token);
      }
      const normalized = tag.trim().toLowerCase();
      if (normalized.length >= 3 && normalized.includes(' ')) {
        terms.add(normalized);
      }
    }
  }
  return [...terms];
}

/**
 * 30-day rolling baseline frequency per term across DISTINCT sources.
 * Computes Z-Score and burst ratio (`x above 30d avg`), firing when
 * `z >= 3.0` and `distinctSources >= 3` in the recent window.
 */
export function detectTrendingBursts(
  articles: TrendingArticleInput[],
  options: TrendingOptions = {},
): TrendingBurstResult[] {
  const now = options.now ?? new Date();
  const windowHours = Math.max(1, options.windowHours ?? DEFAULT_WINDOW_HOURS);
  const lookbackDays = Math.max(
    2,
    options.lookbackDays ?? DEFAULT_LOOKBACK_DAYS,
  );
  const minZScore = options.minZScore ?? DEFAULT_MIN_Z_SCORE;
  const minDistinctSources =
    options.minDistinctSources ?? DEFAULT_MIN_DISTINCT_SOURCES;
  const maxResults = options.maxResults ?? DEFAULT_MAX_RESULTS;

  const windowMs = windowHours * 3_600_000;
  const totalLookbackMs = lookbackDays * 24 * 3_600_000;
  const totalBuckets = Math.max(2, Math.floor(totalLookbackMs / windowMs));
  const baselineBucketCount = totalBuckets - 1;
  const nowMs = now.getTime();

  // term -> bucketIndex -> Set<sourceId>
  const termBuckets = new Map<string, Map<number, Set<string>>>();
  const recentArticleIds = new Map<string, Set<string>>();

  for (const article of articles) {
    const ageMs = nowMs - article.publishedAt.getTime();
    if (ageMs < 0 || ageMs >= totalBuckets * windowMs) continue;

    const bucketIdx = Math.floor(ageMs / windowMs); // 0 = recent window, 1..N-1 = baseline
    const terms = extractCandidateTerms(article);

    for (const term of terms) {
      let buckets = termBuckets.get(term);
      if (!buckets) {
        buckets = new Map<number, Set<string>>();
        termBuckets.set(term, buckets);
      }
      let sources = buckets.get(bucketIdx);
      if (!sources) {
        sources = new Set<string>();
        buckets.set(bucketIdx, sources);
      }
      sources.add(article.sourceId);

      if (bucketIdx === 0) {
        let ids = recentArticleIds.get(term);
        if (!ids) {
          ids = new Set<string>();
          recentArticleIds.set(term, ids);
        }
        ids.add(article.id);
      }
    }
  }

  const bursts: TrendingBurstResult[] = [];

  for (const [term, buckets] of termBuckets.entries()) {
    const recentSources = buckets.get(0);
    const sourcesCount = recentSources?.size ?? 0;
    if (sourcesCount < minDistinctSources) continue;

    let sum = 0;
    const baselineCounts = new Array<number>(baselineBucketCount).fill(0);
    for (let b = 1; b <= baselineBucketCount; b++) {
      const count = buckets.get(b)?.size ?? 0;
      baselineCounts[b - 1] = count;
      sum += count;
    }

    const mean = sum / baselineBucketCount;
    let varianceSum = 0;
    for (const c of baselineCounts) {
      const diff = c - mean;
      varianceSum += diff * diff;
    }
    const rawStddev = Math.sqrt(varianceSum / baselineBucketCount);
    // Floor stddev at 0.5 so zero-variance baselines still detect sharp spikes without false positives
    const stddev = Math.max(rawStddev, 0.5);
    const zScore = (sourcesCount - mean) / stddev;

    if (zScore < minZScore) continue;

    const burstMultiplier =
      mean > 0 ? sourcesCount / mean : sourcesCount / (1 / baselineBucketCount);

    bursts.push({
      term,
      zScore: Number(zScore.toFixed(2)),
      burstMultiplier: Number(burstMultiplier.toFixed(2)),
      sourcesCount,
      windowHours,
      sampleArticleIds: [...(recentArticleIds.get(term) ?? [])].slice(0, 10),
    });
  }

  bursts.sort((a, b) => {
    if (b.zScore !== a.zScore) return b.zScore - a.zScore;
    return b.sourcesCount - a.sourcesCount;
  });

  return bursts.slice(0, maxResults);
}
