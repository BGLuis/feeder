import { Source } from './entities/source.entity';
import { Subscription } from './entities/subscription.entity';

/**
 * Fields are listed one by one so that a column added to Source later stays
 * out of the API until someone decides to expose it.
 */
export function toSourceResponse(source: Source) {
  return {
    id: source.id,
    url: source.url,
    name: source.name,
    type: source.type,
    deliveryMode: source.deliveryMode,
    isPrivate: source.isPrivate,
    lastFetchAt: source.lastFetchAt,
    nextFetchAt: source.nextFetchAt,
    consecutiveMisses: source.consecutiveMisses,
    lastError: visibleError(source),
    lastErrorAt: source.lastErrorAt,
  };
}

export type SourceResponse = ReturnType<typeof toSourceResponse>;

/** A public Source is shared and does not record who wrote its settings. */
export function hasHiddenConfig(source: Source): boolean {
  return !source.isPrivate && Boolean(source.selectors || source.apiConfig);
}

/**
 * Playwright's query errors (`page.$$: …`) can quote the selector, whole or in
 * part. Others with that prefix are unrelated to it, hence the neutral text.
 */
function visibleError(source: Source): string | null {
  const mayQuoteSelector = /^(page|elementHandle)\.\$/.test(
    source.lastError ?? '',
  );
  return mayQuoteSelector && hasHiddenConfig(source)
    ? 'Could not extract items from this page'
    : source.lastError;
}

/** Only for the subscription's own user: includes a private source's selectors. */
export function toSubscriptionResponse(subscription: Subscription) {
  const {
    id,
    customName,
    tags,
    isPaused,
    hideFromTimeline,
    filterHasImage,
    filterKeywords,
    source,
  } = subscription;
  return {
    id,
    customName,
    tags,
    isPaused,
    hideFromTimeline,
    filterHasImage,
    filterKeywords,
    source: {
      ...toSourceResponse(source),
      hasHiddenConfig: hasHiddenConfig(source),
      ...(source.isPrivate ? { selectors: source.selectors } : {}),
    },
  };
}
