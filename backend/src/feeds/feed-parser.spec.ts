import Parser = require('./feed-parser');

const feedWith = (description: string) =>
  `<rss version="2.0"><channel><title>t</title><item><link>https://a.example/1</link><description><![CDATA[${description}]]></description></item></channel></rss>`;

const snippetOf = async (description: string) =>
  (await new Parser().parseString(feedWith(description))).items[0]
    .contentSnippet;

describe('feed parser', () => {
  it('keeps the snippet readable: no tags, and a break between blocks', async () => {
    await expect(
      snippetOf('<p>First &amp; <b>bold</b></p><p>Second<br/>line</p>'),
    ).resolves.toBe('First & bold\nSecond\nline');
  });

  it.each([
    ['<p>a</p> <p>b</p>', 'a\n b'],
    ['<p>a</p>\n  <p>b</p>', 'a\n  b'],
    ['<P>a</P><P>b</P>', 'a\nb'],
    ['a<br>b<br>c', 'a\nb\nc'],
  ])('puts one break between the blocks of %j', async (html, snippet) => {
    await expect(snippetOf(html)).resolves.toBe(snippet);
  });

  // The library's own version needs quadratic time.
  it.each([
    ['unclosed tags', '<'],
    ['unclosed blocks', 'a<p'],
    ['blocks followed by a line break', 'a<p>\n'],
    ['carriage returns', '<\r'],
    ['blocks separated by spaces', '<p> '],
  ])('parses a large feed of %s in linear time', async (_name, part) => {
    const size = 256 * 1024;
    const start = performance.now();
    await snippetOf(part.repeat(size / part.length));
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  const parse = (xml: string) => new Parser().parseString(xml);
  const channel = (content: string) =>
    `<rss version="2.0"><channel>${content}<title>t</title></channel></rss>`;

  it.each([
    ['one declaration', `<!${'a'.repeat(128 * 1024)}>`],
    ['spaces before it', `< \n!${'a'.repeat(128 * 1024)}>`],
    ['many declarations', `<!${'a'.repeat(40 * 1024)}>`.repeat(20)],
    ['a declaration that never ends', `<!${'a'.repeat(128 * 1024)}`],
    [
      'a comment opener in an attribute',
      `<a b="<!--"/><!${'a'.repeat(9_000)}>`,
    ],
  ])('refuses a feed with an oversized declaration: %s', async (_name, xml) => {
    const start = performance.now();
    await expect(parse(channel(xml))).rejects.toThrow('oversized declaration');
    expect(performance.now() - start).toBeLessThan(500);
  });

  it.each([
    ['a doctype', `<!DOCTYPE rss [<!ENTITY a "b">]>${channel('')}`],
    ['a long doctype', `<!doctype rss "${'a'.repeat(9_000)}">${channel('')}`],
    ['a long comment', channel(`<!--${'a'.repeat(9_000)}-->`)],
    ['long CDATA', channel(`<link><![CDATA[${'a'.repeat(9_000)}]]></link>`)],
    ['a short declaration', channel('<!note>')],
    ['a control character', channel('<link>&#11;</link>')],
  ])('still reads a feed with %s', async (_name, xml) => {
    await expect(parse(xml)).resolves.toMatchObject({ title: 't' });
  });
});
