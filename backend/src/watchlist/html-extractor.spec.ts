import { extractTextFromHtml } from './html-extractor';

// Ample for a busy machine: linear work takes well under a second.
const LINEAR_MS = 5_000;

describe('extractTextFromHtml', () => {
  it.each([
    ['comments', 'a<!-- <p>x</p> -->b', 'ab'],
    ['an unclosed comment', 'a<!-- b', 'a!-- b'],
    ['skipped tags', 'a<STYLE>x</style><script>y<b></script>b', 'ab'],
    ['an unclosed script', 'a<script>b<i>c</i>', 'abc'],
    ['an unclosed tag at the end', '<p>a</p><p b', 'p b\na'],
    ['a stray closing tag', '<div>a</i>b</div>c', 'c\nab'],
    [
      'character codes, and drops those that do not exist',
      '&#65;&#x42;&#x110000;&#1114112;C',
      'ABC',
    ],
    ['blocks', '<ul><li>a<li>b</ul>c &amp; d', 'c & d\na\nb'],
  ])('reads %s', (_name, html, text) => {
    expect(extractTextFromHtml(html)).toBe(text);
  });

  it.each([
    ['i', 'x\ny'],
    ['#a i', 'x\ny'],
    ['#a > i', 'x'],
    ['#a > b i', 'y'],
    ['#a > b > i, #c', 'z'],
    ['b > b, i.none', 'y'],
  ])('matches %s', (selector, text) => {
    const html =
      '<div id="a"><i>x</i><b><b><i>y</i></b></b></div><u id="c">z</u>';
    expect(extractTextFromHtml(html, selector)).toBe(text);
  });

  it('keeps reading and matching below the depth limit of the tree', () => {
    const depth = 2_000;
    const html = `${'<div>'.repeat(depth)}<b class="x">a</b>${'</div>'.repeat(depth)}<i>z</i>`;
    expect(extractTextFromHtml(html)).toBe('a\nz');
    expect(extractTextFromHtml(html, 'div .x')).toBe('a');
    expect(extractTextFromHtml(html, 'div i')).toBe('');
  });

  it.each([
    ['unclosed comments', '<!--', ''],
    ['unclosed scripts', '<script>', ''],
    ['unclosed script tags', '<script', '>'],
    ['unclosed tags', '<a ', ''],
    ['open elements and stray closing tags', '<a></b>', ''],
    ['nested blocks', '<p>text', ''],
    ['deep elements', '<b>', ''],
  ])('stays linear with %s', (_name, part, end) => {
    const html = part.repeat((512 * 1024) / part.length) + end;
    for (const selector of [null, 'p', 'b .x,'.repeat(90)]) {
      const start = performance.now();
      extractTextFromHtml(html, selector);
      expect(performance.now() - start).toBeLessThan(LINEAR_MS);
    }
  });

  it('reads a page of nested matches full of codes that do not exist', () => {
    const html =
      '<div>'.repeat(511) + '&#x110000;<'.repeat((3.5 * 1024 * 1024) / 11);
    expect(extractTextFromHtml(`${html}<i>`, 'div')).toBe('');
  });

  it('limits the text that nested matches repeat', () => {
    const html = '<p>text'.repeat((512 * 1024) / 7);
    expect(extractTextFromHtml(html, 'p').length).toBeLessThan(11_000_000);
  });

  it('stops reading nested matches again when they hold no text', () => {
    const html = '<b>'.repeat((3 * 1024 * 1024) / 3);
    const start = performance.now();
    extractTextFromHtml(html, 'b');
    expect(performance.now() - start).toBeLessThan(LINEAR_MS);
  });
});
