import Parser = require('rss-parser');
// @ts-expect-error internal module, which the package's types leave out
import utils = require('rss-parser/lib/utils');
import { replaceTags } from '../common/html/tags';
import { hasCostlyDeclarations } from '../common/xml/declarations';

const BLOCK_TAG = /^<\/?(?:h|br|p|ul|ol|li|blockquote|section|table|tr|div)/i;

/**
 * rss-parser builds `contentSnippet` with regexes that take quadratic time on
 * unclosed tags, and has no option to skip it.
 */
utils.stripHtml = (html: string): string => {
  let lastBlockEnd = -1;
  return replaceTags(html, (tag, offset) => {
    if (!BLOCK_TAG.test(tag)) return '';
    const end = offset + tag.length;
    const followsBlock =
      lastBlockEnd >= 0 && !html.slice(lastBlockEnd, offset).trim();
    lastBlockEnd = end;
    const betweenText =
      offset > 0 &&
      end < html.length &&
      html[offset - 1] !== '\n' &&
      html[end] !== '\n';
    return betweenText && !followsBlock ? '\n' : '';
  });
};

class FeedParser<
  T = Record<string, any>,
  U = Record<string, any>,
> extends Parser<T, U> {
  override parseString(
    ...[xml, callback]: Parameters<Parser<T, U>['parseString']>
  ): ReturnType<Parser<T, U>['parseString']> {
    if (hasCostlyDeclarations(xml)) {
      return Promise.reject(new Error('Feed has oversized declarations.'));
    }
    return super.parseString(xml, callback);
  }
}

export = FeedParser;
