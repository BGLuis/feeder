interface HtmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
  textParts: string[];
}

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

function parseHtmlTree(html: string): HtmlNode {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi,
      '',
    );

  const root: HtmlNode = {
    tag: '#root',
    attrs: {},
    children: [],
    textParts: [],
  };
  const stack: HtmlNode[] = [root];

  const tokenRegex = /<(\/?)([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const [, isClose, rawTag, rawAttrs, text] = match;
    if (text !== undefined) {
      stack[stack.length - 1].textParts.push(decodeHtmlEntities(text));
      continue;
    }

    const tag = rawTag.toLowerCase();
    if (isClose) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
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
    stack[stack.length - 1].children.push(node);

    if (BLOCK_TAGS.has(tag)) {
      stack[stack.length - 1].textParts.push('\n');
    }

    if (!selfClosing) {
      stack.push(node);
    }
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
    const classSet = new Set(
      (node.attrs.class ?? '').split(/\s+/).filter(Boolean),
    );
    for (const cls of sel.classes) {
      if (!classSet.has(cls)) return false;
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

  const matched = new Set<HtmlNode>();

  function matchesChain(
    ancestors: HtmlNode[],
    node: HtmlNode,
    chain: SelectorStep[],
  ): boolean {
    if (!matchesSimple(node, chain[chain.length - 1].simple)) return false;
    if (chain.length === 1) return true;

    let stepIdx = chain.length - 2;
    let cursorPos = ancestors.length - 1;
    let neededCombinator = chain[chain.length - 1].combinator;

    while (stepIdx >= 0) {
      const targetStep = chain[stepIdx];
      if (neededCombinator === '>') {
        if (
          cursorPos < 0 ||
          !matchesSimple(ancestors[cursorPos], targetStep.simple)
        ) {
          return false;
        }
        neededCombinator = targetStep.combinator;
        cursorPos--;
        stepIdx--;
      } else {
        let found = false;
        while (cursorPos >= 0) {
          if (matchesSimple(ancestors[cursorPos], targetStep.simple)) {
            found = true;
            neededCombinator = targetStep.combinator;
            cursorPos--;
            stepIdx--;
            break;
          }
          cursorPos--;
        }
        if (!found) return false;
      }
    }
    return true;
  }

  function walk(node: HtmlNode, ancestors: HtmlNode[]) {
    for (const chain of chains) {
      if (matchesChain(ancestors, node, chain)) {
        matched.add(node);
        break;
      }
    }
    const nextAncestors =
      node.tag === '#root' ? ancestors : [...ancestors, node];
    for (const child of node.children) {
      walk(child, nextAncestors);
    }
  }

  walk(root, []);
  return [...matched];
}

function collectText(node: HtmlNode): string {
  const out: string[] = [];
  if (BLOCK_TAGS.has(node.tag)) out.push('\n');
  for (const part of node.textParts) {
    out.push(part);
  }
  for (const child of node.children) {
    out.push(collectText(child));
  }
  if (BLOCK_TAGS.has(node.tag)) out.push('\n');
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
    return normalizeExtractedText(collectText(tree));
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
  return normalizeExtractedText(matches.map(collectText).join('\n'));
}
