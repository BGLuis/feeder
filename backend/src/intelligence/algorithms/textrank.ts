import {
  buildIdfMap,
  computeTfIdfVector,
  cosineSimilarity,
  stripHtml,
  tokenizeWords,
} from './text-utils';

export interface TextRankOptions {
  maxSentences?: number;
  damping?: number;
  maxIterations?: number;
  convergenceThreshold?: number;
}

const ABBREVIATIONS = [
  'sr',
  'sra',
  'dr',
  'dra',
  'prof',
  'mr',
  'mrs',
  'ms',
  'jr',
  'sr',
  'st',
  'av',
  'inc',
  'ltd',
  'ltda',
  'corp',
  'etc',
  'vs',
  'fig',
  'vol',
  'art',
  'approx',
  'aprox',
  'u.s',
  'u.k',
  'e.u',
  's.a',
  'p.ex',
  'ex',
];

const ABBR_PATTERN = new RegExp(
  `\\b(${ABBREVIATIONS.map((a) => a.replace(/\./g, '\\.')).join('|')})\\.`,
  'gi',
);

const DOT_PLACEHOLDER = '\uE000';
// An article that carries the placeholders itself could repeat a long URL in
// every sentence.
const PLACEHOLDERS = /[\uE000-\uE002]/g;

/**
 * PT/EN/ES-aware sentence segmentation preserving original sentence substrings.
 */
export function segmentSentences(rawText: string): string[] {
  const text = stripHtml(rawText).replace(PLACEHOLDERS, '');
  if (!text) return [];

  // Protect URLs, decimal numbers, and common abbreviations before splitting
  const protectedUrls: string[] = [];
  let masked = text.replace(/https?:\/\/\S+/gi, (match) => {
    const idx = protectedUrls.length;
    protectedUrls.push(match);
    return `\uE001${idx}\uE002`;
  });

  masked = masked.replace(/(\d)\.(\d)/g, `$1${DOT_PLACEHOLDER}$2`);
  masked = masked.replace(ABBR_PATTERN, `$1${DOT_PLACEHOLDER}`);
  // Protect single-letter initials like "J. K. Rowling" or "E. U. A."
  masked = masked.replace(
    /\b([A-ZÀ-Ý])\.(?=\s+[A-ZÀ-Ý])/g,
    `$1${DOT_PLACEHOLDER}`,
  );

  const chunks = masked
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((chunk) =>
      chunk
        .replace(new RegExp(DOT_PLACEHOLDER, 'g'), '.')
        .replace(
          /\uE001(\d+)\uE002/g,
          (_, idx) => protectedUrls[Number(idx)] ?? '',
        )
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((s) => s.length >= 15 && s.split(/\s+/).length >= 3);

  return chunks;
}

/**
 * Extractive summarization using LexRank / TextRank:
 * builds a TF-IDF sentence cosine similarity graph and runs PageRank,
 * returning the top 2-3 original sentences in narrative order (zero hallucination).
 */
export function summarizeTextRank(
  text: string,
  options: TextRankOptions = {},
): string[] {
  const maxSentences = Math.max(1, Math.min(5, options.maxSentences ?? 3));
  const damping = options.damping ?? 0.85;
  const maxIterations = options.maxIterations ?? 50;
  const convergenceThreshold = options.convergenceThreshold ?? 1e-4;

  const sentences = segmentSentences(text);
  if (sentences.length === 0) return [];
  if (sentences.length <= maxSentences) return sentences;

  const n = sentences.length;
  const sentenceTokens = sentences.map((sentence) => {
    const filtered = tokenizeWords(sentence, {
      removeStopwords: true,
      minLength: 2,
    });
    return filtered.length > 0
      ? filtered
      : tokenizeWords(sentence, { removeStopwords: false, minLength: 1 });
  });

  const idfMap = buildIdfMap(sentenceTokens);
  const vectors = sentenceTokens.map((tokens) =>
    computeTfIdfVector(tokens, idfMap),
  );

  // Build row-normalized transition matrix from pairwise cosine similarity
  const weights: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0),
  );
  const rowSums = new Array<number>(n).fill(0);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const sim = cosineSimilarity(vectors[i], vectors[j]);
      if (sim > 0) {
        weights[i][j] = sim;
        weights[j][i] = sim;
        rowSums[i] += sim;
        rowSums[j] += sim;
      }
    }
  }

  let scores = new Array<number>(n).fill(1 / n);

  for (let iter = 0; iter < maxIterations; iter++) {
    const nextScores = new Array<number>(n).fill((1 - damping) / n);

    for (let j = 0; j < n; j++) {
      if (rowSums[j] === 0) {
        const share = (damping * scores[j]) / n;
        for (let i = 0; i < n; i++) {
          nextScores[i] += share;
        }
      } else {
        for (let i = 0; i < n; i++) {
          if (weights[j][i] > 0) {
            nextScores[i] += damping * scores[j] * (weights[j][i] / rowSums[j]);
          }
        }
      }
    }

    let delta = 0;
    for (let i = 0; i < n; i++) {
      delta += Math.abs(nextScores[i] - scores[i]);
    }
    scores = nextScores;
    if (delta < convergenceThreshold) break;
  }

  // Tiny journalistic lead tie-breaker so completely disjoint sentences favor earlier lead lines
  const ranked = sentences
    .map((sentence, index) => ({
      sentence,
      index,
      score: scores[index] + 1e-4 / (index + 1),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.index - b.index);

  return ranked.map((item) => item.sentence);
}
