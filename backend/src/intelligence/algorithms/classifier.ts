import { normalizeWord, tokenizeWords } from './text-utils';

export type ArticleFeedback = 'RELEVANT' | 'CLICKBAIT';

export interface ClassifierArticleInput {
  id?: string;
  title: string;
  sourceId?: string | null;
  sourceName?: string | null;
  tags?: string[] | null;
  autoTags?: string[] | null;
}

export interface LabeledArticleSample extends ClassifierArticleInput {
  feedback: ArticleFeedback;
}

export interface UserClassifierModel {
  relevantCount: number;
  clickbaitCount: number;
  isActive: boolean;
  vocabSize: number;
  totalRelevantTokens: number;
  totalClickbaitTokens: number;
  relevantFeatureCounts: Record<string, number>;
  clickbaitFeatureCounts: Record<string, number>;
}

export interface ArticleClassificationScore {
  relevanceScore: number;
  isClickbait: boolean;
}

const LAPLACE_ALPHA = 1.0;

/**
 * Extracts title unigrams, bigrams, punctuation (`?!`), uppercase ratio buckets,
 * source identifier, and tag features for the per-user Multinomial Naive Bayes classifier.
 */
export function extractArticleFeatures(
  article: ClassifierArticleInput,
): string[] {
  const features: string[] = [];
  const title = article.title ?? '';

  // 1. Title word unigrams + bigrams
  const words = tokenizeWords(title, {
    removeStopwords: false,
    minLength: 2,
    normalize: true,
  });
  for (let i = 0; i < words.length; i++) {
    features.push(`w:${words[i]}`);
    if (i + 1 < words.length) {
      features.push(`bg:${words[i]}_${words[i + 1]}`);
    }
  }

  // 2. Punctuation features (?, !, ?!, !!, ...)
  if (title.includes('!')) features.push('punct:exclaim');
  if (title.includes('?')) features.push('punct:question');
  if (/[!?]{2,}/.test(title)) features.push('punct:multi_punct');
  if (/(\.\.\.|…)/.test(title)) features.push('punct:ellipsis');
  if (/^\s*\d{1,2}\s+\p{L}/u.test(title)) features.push('punct:listicle_lead');

  // 3. Uppercase ratio & ALL-CAPS word signals
  const letters = title.match(/\p{L}/gu) ?? [];
  const upperLetters = title.match(/\p{Lu}/gu) ?? [];
  const upperRatio =
    letters.length > 0 ? upperLetters.length / letters.length : 0;

  if (upperRatio >= 0.7) {
    features.push('caps:very_high');
  } else if (upperRatio >= 0.35) {
    features.push('caps:high');
  } else {
    features.push('caps:normal');
  }

  const rawTokens = title.match(/\p{L}{3,}/gu) ?? [];
  const hasAllCapsWord = rawTokens.some(
    (tok) => tok === tok.toUpperCase() && tok !== tok.toLowerCase(),
  );
  if (hasAllCapsWord) {
    features.push('caps:allcaps_word');
  }

  // 4. Source feature
  if (article.sourceId) {
    features.push(`src:${article.sourceId}`);
  } else if (article.sourceName) {
    features.push(`src:${normalizeWord(article.sourceName)}`);
  }

  // 5. Tags & autoTags features
  const allTags = [
    ...(Array.isArray(article.tags) ? article.tags : []),
    ...(Array.isArray(article.autoTags) ? article.autoTags : []),
  ];
  for (const tag of allTags) {
    const norm = normalizeWord(String(tag));
    if (norm) features.push(`tag:${norm}`);
  }

  return features;
}

/**
 * Trains a per-user Multinomial Naive Bayes classifier from labeled feedback samples.
 * Requires at least one RELEVANT and one CLICKBAIT sample to activate (`isActive = true`).
 */
export function trainUserClassifier(
  samples: LabeledArticleSample[],
): UserClassifierModel {
  let relevantCount = 0;
  let clickbaitCount = 0;
  let totalRelevantTokens = 0;
  let totalClickbaitTokens = 0;
  const relevantFeatureCounts: Record<string, number> = {};
  const clickbaitFeatureCounts: Record<string, number> = {};
  const vocab = new Set<string>();

  for (const sample of samples) {
    const features = extractArticleFeatures(sample);
    if (sample.feedback === 'RELEVANT') {
      relevantCount++;
      for (const feat of features) {
        vocab.add(feat);
        relevantFeatureCounts[feat] = (relevantFeatureCounts[feat] ?? 0) + 1;
        totalRelevantTokens++;
      }
    } else if (sample.feedback === 'CLICKBAIT') {
      clickbaitCount++;
      for (const feat of features) {
        vocab.add(feat);
        clickbaitFeatureCounts[feat] = (clickbaitFeatureCounts[feat] ?? 0) + 1;
        totalClickbaitTokens++;
      }
    }
  }

  const isActive = relevantCount >= 1 && clickbaitCount >= 1;

  return {
    relevantCount,
    clickbaitCount,
    isActive,
    vocabSize: vocab.size,
    totalRelevantTokens,
    totalClickbaitTokens,
    relevantFeatureCounts,
    clickbaitFeatureCounts,
  };
}

/**
 * Scores an article using a trained per-user classifier.
 * Returns neutral `{ relevanceScore: 0.5, isClickbait: false }` when the model is inactive.
 */
export function classifyArticle(
  model: UserClassifierModel,
  article: ClassifierArticleInput,
): ArticleClassificationScore {
  if (!model.isActive) {
    return { relevanceScore: 0.5, isClickbait: false };
  }

  const totalDocs = model.relevantCount + model.clickbaitCount;
  const vocabDenominator = Math.max(1, model.vocabSize);

  let logRelevant = Math.log(model.relevantCount / totalDocs);
  let logClickbait = Math.log(model.clickbaitCount / totalDocs);

  const relDenom = model.totalRelevantTokens + LAPLACE_ALPHA * vocabDenominator;
  const cbDenom = model.totalClickbaitTokens + LAPLACE_ALPHA * vocabDenominator;

  const features = extractArticleFeatures(article);
  for (const feat of features) {
    const relCount = model.relevantFeatureCounts[feat] ?? 0;
    const cbCount = model.clickbaitFeatureCounts[feat] ?? 0;
    logRelevant += Math.log((relCount + LAPLACE_ALPHA) / relDenom);
    logClickbait += Math.log((cbCount + LAPLACE_ALPHA) / cbDenom);
  }

  // Numerically stable softmax for P(RELEVANT | features)
  const maxLog = Math.max(logRelevant, logClickbait);
  const expRel = Math.exp(logRelevant - maxLog);
  const expCb = Math.exp(logClickbait - maxLog);
  const relevanceScore = Number((expRel / (expRel + expCb)).toFixed(4));

  return {
    relevanceScore,
    isClickbait: relevanceScore < 0.5,
  };
}
