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

export = Parser;
