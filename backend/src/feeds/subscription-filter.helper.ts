import { type Article, ArticleKind } from './entities/article.entity';
import type { Subscription } from './entities/subscription.entity';

type SubscriptionFilter = Pick<
  Subscription,
  'filterHasImage' | 'filterKeywords'
>;

/**
 * Must select the same articles as matchesSubscriptionFilter. Expects the
 * aliases `subscription` and `article`. Digests and notices stand for a whole
 * fetch shared by every subscriber, so they always pass. LIKE, because LOCATE
 * does not match a letter with its accented form. JSON_TABLE takes the collation
 * of the connection, which MySQL refuses to mix with the one of the columns.
 */
export const SUBSCRIPTION_FILTER_SQL = `(
  article.kind <> 'ARTICLE'
  OR (
    (subscription.filterHasImage = 0 OR article.imageUrl <> '')
    AND (
      subscription.filterKeywords IS NULL
      OR EXISTS (
        SELECT 1
        FROM JSON_TABLE(
          subscription.filterKeywords,
          '$[*]' COLUMNS (word VARCHAR(60) PATH '$')
        ) AS keyword
        WHERE CONCAT_WS(' ', article.title, article.content) LIKE CONCAT(
          '%',
          REPLACE(REPLACE(REPLACE(keyword.word, '!', '!!'), '%', '!%'), '_', '!_'),
          '%'
        ) COLLATE utf8mb4_0900_ai_ci ESCAPE '!'
      )
    )
  )
)`;

export function hasSubscriptionFilter(filter: SubscriptionFilter): boolean {
  return Boolean(filter.filterHasImage || filter.filterKeywords?.length);
}

export function matchesSubscriptionFilter(
  filter: SubscriptionFilter,
  article: Pick<Article, 'kind' | 'title' | 'content' | 'imageUrl'>,
): boolean {
  if ((article.kind ?? ArticleKind.ARTICLE) !== ArticleKind.ARTICLE)
    return true;
  if (filter.filterHasImage && !article.imageUrl) return false;
  if (!filter.filterKeywords?.length) return true;

  const text = fold(`${article.title} ${article.content ?? ''}`);
  return filter.filterKeywords.some((word) => text.includes(fold(word)));
}

/** NULL rather than an empty list, which the SQL would read as "match nothing". */
export function normalizeKeywords(
  keywords: string[] | null | undefined,
): string[] | null {
  const words = (keywords ?? []).map((word) => word.trim()).filter(Boolean);
  return words.length > 0 ? [...new Set(words)] : null;
}

/** Ignores case and accents, as the collation of the MySQL columns does. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
