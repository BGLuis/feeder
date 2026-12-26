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
});
