interface HtmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
  textParts: string[];
  classes?: Set<string>;
}

// The limit browsers apply. Hostile pages nest without end, and the cost of
// walking and matching grows with the depth.
const MAX_TREE_DEPTH = 512;
// A selector that matches nested elements reads them again once per level. The
// largest page has fewer elements and characters than these limits.
const MAX_TEXT_CHARS = 10 * 1024 * 1024;
const MAX_VISITS = 5_000_000;

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'svg', 'template']);
const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'td',
  'th',
  'tr',
  'ul',
]);

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function parseAttributes(attrSource: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex =
    /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrSource)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

/** Past the last closing marker each opening one would scan to the end. */
function removeComments(html: string): string {
  const end = html.lastIndexOf('-->') + 3;
  if (end < 3) return html;
  return html.slice(0, end).replace(/<!--[\s\S]*?-->/g, '') + html.slice(end);
}

function removeSkippedElements(html: string): string {
  const openTag = /<(script|style|noscript|svg|template)\b[^>]*>/gi;
  const lastTagEnd = html.lastIndexOf('>') + 1;
  const neverClosed = new Set<string>();
  const kept: string[] = [];
  let from = 0;
  let match: RegExpExecArray | null;
  while (
    openTag.lastIndex < lastTagEnd &&
    (match = openTag.exec(html)) !== null
  ) {
    const tag = match[1].toLowerCase();
    if (neverClosed.has(tag)) continue;
    const closeTag = new RegExp(`</${tag}>`, 'gi');
    closeTag.lastIndex = openTag.lastIndex;
    if (!closeTag.test(html)) {
      neverClosed.add(tag);
      continue;
    }
    kept.push(html.slice(from, match.index));
    from = openTag.lastIndex = closeTag.lastIndex;
  }
  kept.push(html.slice(from));
  return kept.join('');
}

function parseHtmlTree(html: string): HtmlNode {
  const cleaned = removeSkippedElements(removeComments(html));
  const lastTagEnd = cleaned.lastIndexOf('>') + 1;

  const root: HtmlNode = {
    tag: '#root',
    attrs: {},
    children: [],
    textParts: [],
  };
  const stack: HtmlNode[] = [root];
  const openCount = new Map<string, number>();

  const tokenRegex = /<(\/?)([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while (
    tokenRegex.lastIndex < lastTagEnd &&
    (match = tokenRegex.exec(cleaned)) !== null
  ) {
    const [, isClose, rawTag, rawAttrs, text] = match;
    if (text !== undefined) {
      stack[stack.length - 1].textParts.push(decodeHtmlEntities(text));
      continue;
    }

    const tag = rawTag.toLowerCase();
    if (isClose) {
      let closed = !openCount.get(tag);
      while (!closed) {
        const node = stack.pop()!;
        openCount.set(node.tag, openCount.get(node.tag)! - 1);
        closed = node.tag === tag;
      }
      continue;
    }

    if (SKIP_TAGS.has(tag)) continue;

    const selfClosing = rawAttrs.trimEnd().endsWith('/') || VOID_TAGS.has(tag);
    const node: HtmlNode = {
      tag,
      attrs: parseAttributes(rawAttrs),
      children: [],
      textParts: [],
    };
    const parent = stack[Math.min(stack.length, MAX_TREE_DEPTH) - 1];
    parent.children.push(node);

    if (BLOCK_TAGS.has(tag)) {
      parent.textParts.push('\n');
    }

    if (!selfClosing) {
      stack.push(node);
      openCount.set(tag, (openCount.get(tag) ?? 0) + 1);
    }
  }
  if (tokenRegex.lastIndex < cleaned.length) {
    const rest = cleaned.slice(tokenRegex.lastIndex);
    stack[stack.length - 1].textParts.push(
      decodeHtmlEntities(rest.replace(/</g, '')),
    );
  }

  return root;
}

interface SimpleSelectorPart {
  tag?: string;
  id?: string;
  classes: string[];
  attrs: { name: string; op?: '=' | '*=' | '^=' | '$='; value?: string }[];
}

function parseSimpleSelector(segment: string): SimpleSelectorPart {
  const part: SimpleSelectorPart = { classes: [], attrs: [] };
  let rest = segment.trim();

  // Extract attribute selectors [...]
  rest = rest.replace(/\[([^\]]+)\]/g, (_m, inner: string) => {
    const attrMatch = inner
      .trim()
      .match(
        /^([a-zA-Z0-9_-]+)(?:\s*(=|\*=|\^=|\$=)\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?$/,
      );
    if (attrMatch) {
      part.attrs.push({
        name: attrMatch[1].toLowerCase(),
        op: attrMatch[2] as any,
        value: attrMatch[3] ?? attrMatch[4] ?? attrMatch[5],
      });
    }
    return '';
  });

  // Extract #id and .class tokens
  const tagMatch = rest.match(/^([a-zA-Z0-9*-]+)/);
  if (tagMatch && tagMatch[1] !== '*') {
    part.tag = tagMatch[1].toLowerCase();
    rest = rest.slice(tagMatch[0].length);
  } else if (rest.startsWith('*')) {
    rest = rest.slice(1);
  }

  const tokenRe = /([#.])([a-zA-Z0-9_-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(rest)) !== null) {
    if (m[1] === '#') part.id = m[2];
    else part.classes.push(m[2]);
  }
  return part;
}

function matchesSimple(node: HtmlNode, sel: SimpleSelectorPart): boolean {
  if (node.tag === '#root') return false;
  if (sel.tag && node.tag !== sel.tag) return false;
  if (sel.id && node.attrs.id !== sel.id) return false;
  if (sel.classes.length > 0) {
    node.classes ??= new Set(
      (node.attrs.class ?? '').split(/\s+/).filter(Boolean),
    );
    for (const cls of sel.classes) {
      if (!node.classes.has(cls)) return false;
    }
  }
  for (const attr of sel.attrs) {
    const actual = node.attrs[attr.name];
    if (actual === undefined) return false;
    if (attr.op && attr.value !== undefined) {
      if (attr.op === '=' && actual !== attr.value) return false;
      if (attr.op === '*=' && !actual.includes(attr.value)) return false;
      if (attr.op === '^=' && !actual.startsWith(attr.value)) return false;
      if (attr.op === '$=' && !actual.endsWith(attr.value)) return false;
    }
  }
  return true;
}

interface SelectorStep {
  combinator: ' ' | '>';
  simple: SimpleSelectorPart;
}

function parseSelectorChain(selector: string): SelectorStep[] {
  const normalized = selector.trim().replace(/\s*>\s*/g, ' > ');
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const steps: SelectorStep[] = [];
  let nextCombinator: ' ' | '>' = ' ';
  for (const tok of tokens) {
    if (tok === '>') {
      nextCombinator = '>';
      continue;
    }
    steps.push({
      combinator: nextCombinator,
      simple: parseSimpleSelector(tok),
    });
    nextCombinator = ' ';
  }
  return steps;
}

function querySelectorAll(root: HtmlNode, selector: string): HtmlNode[] {
  const chains = selector
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseSelectorChain)
    .filter((c) => c.length > 0);

  const matched: HtmlNode[] = [];
  const steps = chains.flatMap((chain) =>
    chain.map((step, index) => ({
      ...step,
      isFirst: index === 0,
      isLast: index === chain.length - 1,
    })),
  );

  // Each step asks whether the one before it matched the parent or any
  // ancestor, so the cost of a node does not grow with its depth.
  function walk(node: HtmlNode, onParent: boolean[], onAncestors: boolean[]) {
    const onNode = steps.map(
      ({ combinator, simple, isFirst }, i) =>
        (isFirst || (combinator === '>' ? onParent : onAncestors)[i - 1]) &&
        matchesSimple(node, simple),
    );
    if (steps.some(({ isLast }, i) => isLast && onNode[i])) matched.push(node);
    if (node.children.length === 0) return;
    const onPath = onAncestors.map((hit, i) => hit || onNode[i]);
    for (const child of node.children) {
      walk(child, onNode, onPath);
    }
  }

  const none = steps.map(() => false);
  walk(root, none, none);
  return matched;
}

function collectText(nodes: HtmlNode[]): string {
  const out: string[] = [];
  let length = 0;
  let visits = 0;
  const push = (text: string) => {
    out.push(text);
    length += text.length;
  };
  const visit = (node: HtmlNode) => {
    if (length > MAX_TEXT_CHARS || ++visits > MAX_VISITS) return;
    if (BLOCK_TAGS.has(node.tag)) push('\n');
    node.textParts.forEach(push);
    node.children.forEach(visit);
    if (BLOCK_TAGS.has(node.tag)) push('\n');
  };
  nodes.forEach((node, index) => {
    if (index > 0) push('\n');
    visit(node);
  });
  return out.join('');
}

export function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
}

export function extractTextFromHtml(
  html: string,
  cssSelector?: string | null,
): string {
  const tree = parseHtmlTree(html);
  const selector = cssSelector?.trim();
  if (!selector) {
    return normalizeExtractedText(collectText([tree]));
  }

  // Support optional @attr suffix just like ScraperProcessor selectors
  const attrMatch = selector.match(/^(.+?)\s*@([a-zA-Z0-9_-]+)$/);
  const cleanSelector = attrMatch ? attrMatch[1].trim() : selector;
  const attrName = attrMatch ? attrMatch[2].toLowerCase() : null;

  const matches = querySelectorAll(tree, cleanSelector);
  if (matches.length === 0) return '';

  if (attrName) {
    return normalizeExtractedText(
      matches.map((n) => n.attrs[attrName] ?? '').join('\n'),
    );
  }
  return normalizeExtractedText(collectText(matches));
}
