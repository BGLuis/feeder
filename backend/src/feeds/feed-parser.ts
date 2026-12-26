import Parser = require('rss-parser');
// @ts-expect-error internal module, which the package's types leave out
import utils = require('rss-parser/lib/utils');
import { replaceTags } from '../common/html/tags';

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

const MAX_DECLARATION_LENGTH = 2_000;
const DECLARATION = /<\s*!(?!--|\[CDATA\[|DOCTYPE)/i;

/** The XML tokenizer reads a declaration again for each of its characters. */
function hasOversizedDeclaration(xml: string): boolean {
  return xml.split('>').some((part) => {
    if (part.length <= MAX_DECLARATION_LENGTH) return false;
    const start = part.search(DECLARATION);
    return start >= 0 && part.length - start > MAX_DECLARATION_LENGTH;
  });
}

class FeedParser<
  T = Record<string, any>,
  U = Record<string, any>,
> extends Parser<T, U> {
  override parseString(
    ...[xml, callback]: Parameters<Parser<T, U>['parseString']>
  ): ReturnType<Parser<T, U>['parseString']> {
    if (hasOversizedDeclaration(xml)) {
      return Promise.reject(new Error('Feed has an oversized declaration.'));
    }
    return super.parseString(xml, callback);
  }
}

export = FeedParser;
