import { removeElements, readSocialImage, stripTags } from './tags';

const LINEAR_MS = 1_000;
const elapsed = (run: () => unknown) => {
  const start = performance.now();
  run();
  return performance.now() - start;
};

describe('stripTags', () => {
  it.each([
    ['<p>Hello <b>world</b></p>', 'Hello world'],
    ['1 < 2', '1 < 2'],
    ['<b>1</b> < 2', '1 < 2'],
    ['a <> b', 'a <> b'],
    ['<a title="<">x</a>', 'x'],
    ['<img\nsrc="a">text', 'text'],
    ['', ''],
  ])('%j -> %j', (html, text) => {
    expect(stripTags(html)).toBe(text);
  });

  it('stays linear when tags are never closed', () => {
    const html = '<'.repeat(5 * 1024 * 1024);
    expect(elapsed(() => stripTags(html))).toBeLessThan(LINEAR_MS);
  });
});

describe('removeElements', () => {
  it.each([
    ['a<svg><b>x</b></svg>b<STYLE a="1">y</STYLE>c', 'a|b|c'],
    ['a<svg>b<style>c</style>d', 'a<svg>b|d'],
    ['a<styled>b</styled>', 'a<styled>b</styled>'],
  ])('%j -> %j', (html, text) => {
    expect(removeElements(html, ['svg', 'style'], '|')).toBe(text);
  });

  it.each([
    ['', '<svg ', ''],
    ['<p>text</p>', '<svg ', ''],
    ['<p>text</p>', '<svg <style ', '>'],
    ['', '<svg>', ''],
    ['', '<svg></style>', ''],
  ])('stays linear with %j, then %j repeated, then %j', (start, part, end) => {
    const html = start + part.repeat((256 * 1024) / part.length) + end;
    expect(elapsed(() => removeElements(html, ['svg', 'style']))).toBeLessThan(
      LINEAR_MS,
    );
  });
});

describe('readSocialImage', () => {
  const image = 'https://a.example/i.jpg';

  it.each([
    ['og:image', `<meta property="og:image" content="${image}">`],
    ['content first', `<meta content='${image}' property='og:image'/>`],
    ['secure_url', `<meta property="og:image:secure_url" content="${image}">`],
    ['twitter:image', `<meta name="twitter:image" content="${image}">`],
    ['twitter:image:src', `<META NAME="twitter:image:src" CONTENT="${image}">`],
    ['image_src', `<link rel="image_src" href="${image}">`],
    [
      'the first with a value',
      `<meta property="og:title" content="t"><meta property="og:image" content="">
       <meta property="og:image" content="${image}"><meta property="og:image" content="b">`,
    ],
    [
      'a meta tag over an earlier link',
      `<link rel="image_src" href="b"><meta property="og:image" content="${image}">`,
    ],
  ])('reads %s', (_name, html) => {
    expect(readSocialImage(`<head>${html}</head>`)).toBe(image);
  });

  it('ignores other tags and the body', () => {
    expect(
      readSocialImage(
        `<meta property="og:image:width" content="9"><link rel="icon" href="b"></head><meta property="og:image" content="c">`,
      ),
    ).toBeNull();
  });

  it.each([
    ['unclosed tags', '<meta name="og:image" '],
    ['content first', '<meta content="a" '],
    ['links', '<link rel="image_src" '],
    ['a name without a value', 'a'],
    ['spaces', ' '],
    ['open quotes', ' content="'],
  ])('stays linear with %s', (_name, part) => {
    const body = part.repeat(Math.ceil((256 * 1024) / part.length));
    for (const html of [body, `<meta ${body}>`, `${body}>`]) {
      expect(elapsed(() => readSocialImage(html))).toBeLessThan(LINEAR_MS);
    }
  });
});
