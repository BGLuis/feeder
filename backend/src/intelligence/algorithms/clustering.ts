import * as crypto from 'crypto';
import {
  buildIdfMap,
  computeTfIdfVector,
  cosineSimilarity,
  stripHtml,
  tokenizeWords,
  vectorNorm,
} from './text-utils';

export interface ClusterCandidate {
  id: string;
  title: string;
  content?: string | null;
  sourceId: string;
  sourceName: string;
  publishedAt: Date;
  simhash?: string | null;
  clusterId?: string | null;
}

export interface ClusterMatchResult {
  matched: boolean;
  reason: 'simhash' | 'tfidf' | null;
  matchedArticleId: string | null;
  clusterId: string | null;
  hammingDistance: number | null;
  cosineSimilarity: number;
}

export interface ClusteringOptions {
  simhashMaxDistance?: number;
  cosineThreshold?: number;
  windowHours?: number;
}

const DEFAULT_SIMHASH_MAX_DISTANCE = 4;
const DEFAULT_COSINE_THRESHOLD = 0.65;
const DEFAULT_WINDOW_HOURS = 72;

function hashToken64(token: string): bigint {
  const digest = crypto.createHash('md5').update(token).digest();
  return digest.readBigUInt64BE(0);
}

/**
 * Computes a 64-bit SimHash fingerprint as a 16-character lowercase hex string.
 */
export function computeSimHash(text: string): string {
  const clean = stripHtml(text);
  let tokens = tokenizeWords(clean, { removeStopwords: true, minLength: 2 });
  if (tokens.length === 0) {
    tokens = tokenizeWords(clean, { removeStopwords: false, minLength: 1 });
  }
  if (tokens.length === 0) {
    return '0000000000000000';
  }

  const weights = new Map<string, number>();
  for (const token of tokens) {
    // Weight longer domain terms slightly higher and break integer +/-1 ties
    const termWeight = 1 + Math.log2(1 + token.length) * 0.25;
    weights.set(token, (weights.get(token) ?? 0) + termWeight);
  }

  const v = new Float64Array(64);
  for (const [feature, weight] of weights.entries()) {
    const h = hashToken64(feature);
    for (let bit = 0; bit < 64; bit++) {
      if ((h >> BigInt(bit)) & 1n) {
        v[bit] += weight;
      } else {
        v[bit] -= weight;
      }
    }
  }

  let fingerprint = 0n;
  for (let bit = 0; bit < 64; bit++) {
    if (v[bit] > 0) {
      fingerprint |= 1n << BigInt(bit);
    }
  }

  return fingerprint.toString(16).padStart(16, '0');
}

export function hammingDistance(hashA: string, hashB: string): number {
  if (!hashA || !hashB) return 64;
  try {
    const a = BigInt(`0x${hashA}`);
    const b = BigInt(`0x${hashB}`);
    let xor = a ^ b;
    let dist = 0;
    while (xor > 0n) {
      xor &= xor - 1n;
      dist++;
    }
    return dist;
  } catch {
    return 64;
  }
}

export function isNearDuplicate(
  hashA: string,
  hashB: string,
  maxDistance = DEFAULT_SIMHASH_MAX_DISTANCE,
): boolean {
  return hammingDistance(hashA, hashB) <= maxDistance;
}

function buildArticleTokens(article: {
  title: string;
  content?: string | null;
}): string[] {
  const titleTokens = tokenizeWords(article.title, {
    removeStopwords: true,
    minLength: 2,
  });
  const bodyTokens = tokenizeWords(stripHtml(article.content), {
    removeStopwords: true,
    minLength: 2,
  });
  // Weight title terms twice so headlines anchor story identity
  const combined = [...titleTokens, ...titleTokens, ...bodyTokens];
  if (combined.length > 0) return combined;
  return tokenizeWords(`${article.title} ${stripHtml(article.content)}`, {
    removeStopwords: false,
    minLength: 1,
  });
}

/**
 * Finds the best matching cluster candidate within a 72h rolling window using
 * 64-bit SimHash (near-exact) and TF-IDF Cosine Similarity (> 0.65).
 */
export function matchArticleToCluster(
  target: ClusterCandidate,
  candidates: ClusterCandidate[],
  options: ClusteringOptions = {},
): ClusterMatchResult {
  const simhashMaxDistance =
    options.simhashMaxDistance ?? DEFAULT_SIMHASH_MAX_DISTANCE;
  const cosineThreshold = options.cosineThreshold ?? DEFAULT_COSINE_THRESHOLD;
  const windowHours = options.windowHours ?? DEFAULT_WINDOW_HOURS;

  const targetTime = target.publishedAt.getTime();
  const maxAgeMs = windowHours * 3_600_000;

  const inWindow = candidates.filter((c) => {
    if (c.id === target.id) return false;
    return Math.abs(targetTime - c.publishedAt.getTime()) <= maxAgeMs;
  });

  if (inWindow.length === 0) {
    return {
      matched: false,
      reason: null,
      matchedArticleId: null,
      clusterId: null,
      hammingDistance: null,
      cosineSimilarity: 0,
    };
  }

  const targetSimhash =
    target.simhash ??
    computeSimHash(`${target.title} ${stripHtml(target.content)}`);

  // 1. Check near-exact SimHash duplicates first
  let bestSimCandidate: ClusterCandidate | null = null;
  let bestDistance = 65;

  for (const candidate of inWindow) {
    const candidateHash =
      candidate.simhash ??
      computeSimHash(`${candidate.title} ${stripHtml(candidate.content)}`);
    const dist = hammingDistance(targetSimhash, candidateHash);
    if (dist <= simhashMaxDistance && dist < bestDistance) {
      bestDistance = dist;
      bestSimCandidate = candidate;
    }
  }

  // 2. Compute TF-IDF cosine similarity across window corpus
  const targetTokens = buildArticleTokens(target);
  const candidateTokenLists = inWindow.map((c) => buildArticleTokens(c));
  const idfMap = buildIdfMap([targetTokens, ...candidateTokenLists]);
  const targetVec = computeTfIdfVector(targetTokens, idfMap);

  let bestCosineCandidate: ClusterCandidate | null = null;
  let bestCosine = 0;

  for (let i = 0; i < inWindow.length; i++) {
    const sim = cosineSimilarity(
      targetVec,
      computeTfIdfVector(candidateTokenLists[i], idfMap),
    );
    if (sim > bestCosine) {
      bestCosine = sim;
      bestCosineCandidate = inWindow[i];
    }
  }

  if (bestSimCandidate) {
    return {
      matched: true,
      reason: 'simhash',
      matchedArticleId: bestSimCandidate.id,
      clusterId: bestSimCandidate.clusterId ?? null,
      hammingDistance: bestDistance,
      cosineSimilarity: Number(bestCosine.toFixed(4)),
    };
  }

  if (bestCosineCandidate && bestCosine > cosineThreshold) {
    return {
      matched: true,
      reason: 'tfidf',
      matchedArticleId: bestCosineCandidate.id,
      clusterId: bestCosineCandidate.clusterId ?? null,
      hammingDistance: null,
      cosineSimilarity: Number(bestCosine.toFixed(4)),
    };
  }

  return {
    matched: false,
    reason: null,
    matchedArticleId: null,
    clusterId: null,
    hammingDistance: null,
    cosineSimilarity: Number(bestCosine.toFixed(4)),
  };
}

export function selectRepresentativeArticle(
  articles: ClusterCandidate[],
): ClusterCandidate {
  const ranked = articles.map((article) => ({
    article,
    length: stripHtml(article.content).length,
  }));
  ranked.sort(
    (a, b) =>
      b.length - a.length ||
      a.article.publishedAt.getTime() - b.article.publishedAt.getTime(),
  );
  return ranked[0].article;
}

export function deriveTopicLabel(articles: { title: string }[]): string {
  if (articles.length === 0) return '';
  if (articles.length === 1) return articles[0].title.slice(0, 255);

  const tokenLists = articles.map((a) =>
    tokenizeWords(a.title, { removeStopwords: true, minLength: 2 }),
  );
  const idf = buildIdfMap(tokenLists);
  const avgVec = new Map<string, number>();

  for (const tokens of tokenLists) {
    const vec = computeTfIdfVector(tokens, idf);
    for (const [term, val] of vec.entries()) {
      avgVec.set(term, (avgVec.get(term) ?? 0) + val);
    }
  }

  // Pick the title with highest similarity to the centroid title vector
  let bestTitle = articles[0].title;
  let bestScore = -1;
  const centroidNorm = vectorNorm(avgVec);
  for (let i = 0; i < articles.length; i++) {
    const vec = computeTfIdfVector(tokenLists[i], idf);
    const score = cosineSimilarity(vec, avgVec, centroidNorm);
    if (score > bestScore) {
      bestScore = score;
      bestTitle = articles[i].title;
    }
  }
  return bestTitle.slice(0, 255);
}
