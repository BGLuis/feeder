/**
 * Regexes over remote HTML, kept linear: on hostile input a backtracking one
 * holds the event loop, and the whole API with it, for minutes.
 */

/** After the last `>` no tag can match, and each `<` would scan to the end. */
export function replaceTags(
  html: string,
  replace: (tag: string, offset: number) => string,
): string {
  const end = html.lastIndexOf('>') + 1;
  return html.slice(0, end).replace(/<[^>]*>/g, replace) + html.slice(end);
}

export function stripTags(html: string): string {
  return replaceTags(html, (tag) => (tag === '<>' ? tag : ''));
}

/** Removes whole elements, text included. One that is never closed stays. */
export function removeElements(
  html: string,
  names: Iterable<string>,
  replacement = '',
): string {
  const openTag = new RegExp(`<(${[...names].join('|')})\\b[^>]*>`, 'gi');
  const lastTagEnd = html.lastIndexOf('>') + 1;
  const neverClosed = new Set<string>();
  const kept: string[] = [];
  let from = 0;
  let match: RegExpExecArray | null;
  while (
    openTag.lastIndex < lastTagEnd &&
    (match = openTag.exec(html)) !== null
  ) {
    const name = match[1].toLowerCase();
    if (neverClosed.has(name)) continue;
    const closeTag = new RegExp(`</${name}>`, 'gi');
    closeTag.lastIndex = openTag.lastIndex;
    if (!closeTag.test(html)) {
      neverClosed.add(name);
      continue;
    }
    kept.push(html.slice(from, match.index));
    from = openTag.lastIndex = closeTag.lastIndex;
  }
  kept.push(html.slice(from));
  return kept.join(replacement);
}

/** Every closed `<name …>` tag. */
export function findTags(html: string, name: string): string[] {
  const closed = html.slice(0, html.lastIndexOf('>') + 1);
  return closed.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];
}

function readAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  // The lookbehind allows one attempt per name, not one per letter of it.
  const pattern = /(?<=[\s"'])([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const [, name, double, single] of tag.matchAll(pattern)) {
    const key = name.toLowerCase();
    if (!attributes.has(key)) attributes.set(key, double ?? single);
  }
  return attributes;
}

const SOCIAL_IMAGE_NAMES = new Set([
  'og:image',
  'og:image:secure_url',
  'twitter:image',
  'twitter:image:src',
]);

/** The image a page declares in its `<head>` for social sharing. */
export function readSocialImage(html: string): string | null {
  const head = html.split(/<\/head>/i, 1)[0];
  for (const tag of findTags(head, 'meta')) {
    const attributes = readAttributes(tag);
    const isImage = [attributes.get('property'), attributes.get('name')].some(
      (name) => name && SOCIAL_IMAGE_NAMES.has(name.toLowerCase()),
    );
    const content = attributes.get('content');
    if (isImage && content) return content;
  }
  for (const tag of findTags(head, 'link')) {
    const attributes = readAttributes(tag);
    const href = attributes.get('href');
    if (attributes.get('rel')?.toLowerCase() === 'image_src' && href) {
      return href;
    }
  }
  return null;
}
