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
  let lastBreakEnd = -1;
  return replaceTags(html, (tag, offset) => {
    const end = offset + tag.length;
    const betweenText =
      offset > 0 &&
      end < html.length &&
      html[offset - 1] !== '\n' &&
      html[end] !== '\n';
    if (!betweenText || offset === lastBreakEnd || !BLOCK_TAG.test(tag)) {
      return '';
    }
    lastBreakEnd = end;
    return '\n';
  });
};

export = Parser;
