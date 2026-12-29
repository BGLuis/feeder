import Parser from 'rss-parser';
import * as ssrf from '../common/net/ssrf-guard';
import { discoverFeeds, extractFeedLinks } from './feed-discovery.helper';

const PAGE = 'https://example.com/blog/';

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom blog</title>
  <id>urn:uuid:60a76c80-d399-11d9-b93C-0003939e0af6</id>
  <updated>2026-12-13T18:30:02Z</updated>
  <entry>
    <title>First entry</title>
    <link href="https://example.com/first"/>
    <id>urn:uuid:1225c695-cfb8-4ebb-aaaa-80da344efa6a</id>
    <updated>2026-12-13T18:30:02Z</updated>
  </entry>
</feed>`;

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>RSS blog</title>
<item><title>One</title><link>https://example.com/one</link></item>
</channel></rss>`;

function respond(body: BodyInit | null, init?: ResponseInit) {
  return jest
    .spyOn(ssrf, 'safeFetch')
    .mockResolvedValueOnce(new Response(body, init));
}

afterEach(() => jest.restoreAllMocks());

describe('extractFeedLinks', () => {
  it('returns every RSS and Atom link in page order, as absolute URLs', () => {
    const html = `<html><head>
      <link rel="stylesheet" href="/app.css">
      <link rel="alternate" type="application/rss+xml" title="Posts" href="/feed.xml">
      <link rel="alternate" type="application/atom+xml" title="Comments" href="comments.atom">
      <link rel="alternate" hreflang="pt" href="/pt/">
      <link rel="alternate" type="application/json" href="/feed.json">
    </head></html>`;

    expect(extractFeedLinks(html, PAGE)).toEqual([
      {
        url: 'https://example.com/feed.xml',
        title: 'Posts',
        type: 'application/rss+xml',
      },
      {
        url: 'https://example.com/blog/comments.atom',
        title: 'Comments',
        type: 'application/atom+xml',
      },
    ]);
  });

  it('reads attributes in any order, case and quoting, and rel as a token list', () => {
    const html = `<LINK HREF='/a.xml' TYPE='Application/RSS+XML; charset=utf-8' REL='home Alternate'>
      <link href=/b.xml type=application/rss+xml rel=alternate>
      <link
        title="x > y"
        rel = "alternate"
        type="application/atom+xml" href="/c.xml"/>
      <link data-rel="alternate" rel="icon" type="application/rss+xml" href="/no.xml">`;

    expect(extractFeedLinks(html, PAGE).map((f) => f.url)).toEqual([
      'https://example.com/a.xml',
      'https://example.com/b.xml',
      'https://example.com/c.xml',
    ]);
  });

  it('resolves against <base>, itself relative to the page', () => {
    const html = `<base target="_blank"><base href="/site/">
      <link rel="alternate" type="application/rss+xml" href="feed.xml">`;

    expect(extractFeedLinks(html, PAGE)[0].url).toBe(
      'https://example.com/site/feed.xml',
    );
  });

  it('decodes entities in href and title without touching query parameters', () => {
    const html = `<link rel="alternate" type="application/rss+xml"
      title="Caf&eacute; &raquo; Feed &#8211; it&#x27;s" href="/f?a=1&amp;b=2&copy=3">`;

    expect(extractFeedLinks(html, PAGE)[0]).toMatchObject({
      url: 'https://example.com/f?a=1&b=2&copy=3',
      title: "Café » Feed – it's",
    });
  });

  it('ignores links inside comments and scripts', () => {
    const link = (href: string) =>
      `<link rel="alternate" type="application/rss+xml" href="${href}">`;
    const html = `<!-- ${link('/commented.xml')} -->
      <script>document.write('${link('/scripted.xml')}')</script>
      ${link('/real.xml')}
      <!-- never closed ${link('/tail.xml')}`;

    expect(extractFeedLinks(html, PAGE).map((f) => f.url)).toEqual([
      'https://example.com/real.xml',
    ]);
  });

  it.each([
    ['a doubled closing quote', '<link rel="stylesheet" href="/x.css"">'],
    ['an apostrophe in a bare value', "<link rel=x title=Bob's>"],
    ['a quote inside a quoted value', '<link rel="x" title="5" tall">'],
    ['a stray quote in <base>', '<base target="_blank"">'],
  ])('finds the feeds after %s', (_, broken) => {
    const html = `${broken}
      <link rel="alternate" type="application/rss+xml" title="It's" href="/feed.xml">`;

    expect(extractFeedLinks(html, PAGE)).toEqual([
      {
        url: 'https://example.com/feed.xml',
        title: "It's",
        type: 'application/rss+xml',
      },
    ]);
  });

  it.each(['<!-->', '<!--->', '<!-- x --!>'])(
    'finds the feeds after %s, which HTML reads as a closed comment',
    (comment) => {
      const html = `${comment}
        <link rel="alternate" type="application/rss+xml" href="/feed.xml">
        <!-- x -->`;

      expect(extractFeedLinks(html, PAGE)).toHaveLength(1);
    },
  );

  it('drops the hrefs that SubscribeDto would reject, and duplicates', () => {
    const hrefs = [
      'javascript:alert(1)',
      'feed:https://example.com/feed.xml',
      'http://10.0.0.1/feed.xml',
      'http://localhost/feed.xml',
      'http://[bad/feed.xml',
      '',
      `/${'a'.repeat(2048)}`,
      '/ok.xml',
      'https://example.com/ok.xml',
    ];
    const html = hrefs
      .map(
        (href) =>
          `<link rel="alternate" type="application/rss+xml" href="${href}">`,
      )
      .join('');

    expect(extractFeedLinks(html, PAGE).map((f) => f.url)).toEqual([
      'https://example.com/ok.xml',
    ]);
  });

  it('caps the number of feeds and the title length', () => {
    const html = Array.from(
      { length: 50 },
      (_, i) =>
        `<link rel="alternate" type="application/rss+xml" title="${'t'.repeat(5000)}" href="/${i}.xml">`,
    ).join('');

    const feeds = extractFeedLinks(html, PAGE);
    expect(feeds).toHaveLength(20);
    expect(feeds[0].title).toHaveLength(200);
  });

  it('finds a feed declared after hundreds of alternates that are not feeds', () => {
    const hreflang = Array.from(
      { length: 500 },
      (_, i) => `<link rel="alternate" hreflang="x-${i}" href="/${i}/">`,
    ).join('');
    const repeated =
      `<link rel="alternate" type="application/rss+xml" href="/a.xml">`.repeat(
        500,
      );
    const html = `${hreflang}${repeated}
      <link rel="alternate" type="application/rss+xml" href="/b.xml">`;

    expect(extractFeedLinks(html, PAGE).map((f) => f.url)).toEqual([
      'https://example.com/a.xml',
      'https://example.com/b.xml',
    ]);
  });

  it('gives up on a page after 100 links that lead nowhere', () => {
    const page = (rejected: number) =>
      Array.from({ length: rejected }, (_, i) => `http://10.0.0.1/${i}`)
        .concat('/ok.xml')
        .map(
          (href) =>
            `<link rel="alternate" type="application/rss+xml" href="${href}">`,
        )
        .join('');

    expect(extractFeedLinks(page(99), PAGE)).toHaveLength(1);
    expect(extractFeedLinks(page(100), PAGE)).toEqual([]);
  });

  it('ignores a <base> too long to be a URL', () => {
    const html = `<base href="/${'a'.repeat(2048)}/">
      <link rel="alternate" type="application/rss+xml" href="feed.xml">`;

    expect(extractFeedLinks(html, PAGE).map((f) => f.url)).toEqual([
      'https://example.com/blog/feed.xml',
    ]);
  });

  describe('stays fast on hostile HTML', () => {
    const SIZE = 1024 * 1024;
    const fill = (piece: string) =>
      piece.repeat(Math.ceil(SIZE / piece.length));
    const feedLink = (href: string) =>
      `<link rel=alternate type=application/rss+xml href="${href}">`;
    const idnHost = (seed: number) =>
      Array.from({ length: 2000 }, (_, i) =>
        String.fromCodePoint(0x4e00 + ((i * 7919 + seed) % 20000)),
      ).join('');

    it.each([
      ['unclosed comments', fill('<!--')],
      ['unclosed scripts', fill('<script ')],
      ['unclosed links', fill('<link ')],
      ['links with odd quotes', fill(`<link a="' `)],
      ['equal signs', `<link ${fill('= a= ')}`],
      ['blanks', `<link ${fill('a          ')}`],
      ['one tag full of quoted values', `<link ${fill('=""')}`],
      ['one tag full of open quotes', `<link ${fill(` a="'`)}`],
      ['many tags', fill('<link a>')],
      ['many rejected feeds', fill(feedLink('http://10.0.0.1/'))],
      [
        'a long <base> and many feeds',
        `<base href="https://example.com/${fill('a')}">${Array.from(
          { length: 20_000 },
          (_, i) => feedLink(`http://10.0.0.1/${i}`),
        ).join('')}`,
      ],
      [
        'many long international hosts',
        Array.from({ length: 800 }, (_, i) =>
          feedLink(`http://${idnHost(i)}/`),
        ).join(''),
      ],
    ])('%s', (_, html) => {
      const start = Date.now();
      extractFeedLinks(html, PAGE);
      expect(Date.now() - start).toBeLessThan(1500);
    });
  });
});

describe('discoverFeeds', () => {
  it.each([
    ['RSS', RSS],
    ['Atom', ATOM],
    [
      'RSS 0.91 with a DOCTYPE',
      `<?xml version="1.0"?><!-- <b>x</b> <i>y</i> -->
      <!DOCTYPE rss [<!ENTITY copy "&#169;">]>
      <rss version="0.91"><channel><title>Old</title></channel></rss>`,
    ],
    [
      'RSS 1.0',
      `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
      <channel><title>RDF</title></channel></rdf:RDF>`,
    ],
  ])('returns the URL itself when it already is %s', async (_, xml) => {
    // The scraper's parser must agree that this is a feed.
    await expect(new Parser().parseString(xml)).resolves.toBeDefined();
    respond(xml);
    await expect(discoverFeeds('https://example.com/f', '')).resolves.toEqual([
      { url: 'https://example.com/f' },
    ]);
  });

  it('relies on rss-parser reading Atom the way the scraper needs it', async () => {
    const feed = await new Parser().parseString(ATOM);
    expect(feed.title).toBe('Atom blog');
    expect(feed.items[0]).toMatchObject({
      title: 'First entry',
      link: 'https://example.com/first',
    });
  });

  it('judges a URL that negotiates its content by what the scraper will get', async () => {
    const fetchSpy = jest
      .spyOn(ssrf, 'safeFetch')
      .mockImplementationOnce((_url, init) =>
        Promise.resolve(
          new Response(
            new Headers(init.headers)
              .get('accept')
              ?.startsWith('application/rss+xml')
              ? RSS
              : '<link rel="alternate" type="application/rss+xml" href="/main.xml">',
          ),
        ),
      );
    await expect(discoverFeeds(PAGE, '')).resolves.toEqual([{ url: PAGE }]);
    // Servers also answer by user agent, and the scraper sends none of its own.
    expect(fetchSpy.mock.calls[0][1].headers).toEqual({
      accept: 'application/rss+xml, application/xml, text/xml, */*',
    });
  });

  it.each([
    ['another XML format', '<opml version="2.0"><body/></opml>'],
    ['RSS without a version', '<rss><channel><title>x</title></channel></rss>'],
    [
      'a prefixed Atom root',
      '<atom:feed xmlns:atom="http://www.w3.org/2005/Atom"><atom:title>x</atom:title></atom:feed>',
    ],
  ])('does not take %s for a feed', async (_, xml) => {
    // The scraper's parser must agree that this is not a feed.
    await expect(new Parser().parseString(xml)).rejects.toThrow(
      'Feed not recognized',
    );
    respond(xml);
    await expect(discoverFeeds(PAGE, '')).resolves.toEqual([]);
  });

  it('does not take a page for a feed because it quotes one', async () => {
    respond(`<!doctype html><html><body><pre>${RSS}</pre></body></html>`);
    await expect(discoverFeeds(PAGE, '')).resolves.toEqual([]);
  });

  it('recognises a feed by its root, without reading its items', async () => {
    respond('<rss version="2.0"><channel><item><title>Cut at the ca');
    await expect(discoverFeeds(PAGE, '')).resolves.toEqual([{ url: PAGE }]);
  });

  it.each(['<!--', '<?', '<!'])(
    'looks for the root of a document full of %s in linear time',
    async (piece) => {
      const start = Date.now();
      respond(piece.repeat((1024 * 1024) / piece.length));
      await expect(discoverFeeds(PAGE, '')).resolves.toEqual([]);
      expect(Date.now() - start).toBeLessThan(1500);
    },
  );

  it('returns an empty list for a page without feed links', async () => {
    respond('<html><head><title>Hi</title></head></html>');
    await expect(discoverFeeds(PAGE, '')).resolves.toEqual([]);
  });

  it('resolves relative links against the URL reached after redirects', async () => {
    const res = new Response(
      '<link rel="alternate" type="application/rss+xml" href="feed.xml">',
    );
    Object.defineProperty(res, 'url', { value: 'https://www.new.org/blog/' });
    jest.spyOn(ssrf, 'safeFetch').mockResolvedValueOnce(res);

    const [feed] = await discoverFeeds('https://old.org/', '');
    expect(feed.url).toBe('https://www.new.org/blog/feed.xml');
  });

  it('finds a link far into a large page', async () => {
    respond(
      `<script>${'x'.repeat(2 * 1024 * 1024)}</script>
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">`,
    );
    const feeds = await discoverFeeds(PAGE, '');
    expect(feeds.map((f) => f.url)).toEqual(['https://example.com/feed.xml']);
  });

  it('does not crash on a page that is not UTF-8', async () => {
    respond(
      Buffer.from(
        '<link rel="alternate" type="application/rss+xml" title="Notícias" href="/feed.xml">',
        'latin1',
      ),
    );
    const [feed] = await discoverFeeds(PAGE, '');
    expect(feed.url).toBe('https://example.com/feed.xml');
  });

  it('rejects when the page answers with an error status', async () => {
    respond('nope', { status: 404 });
    await expect(discoverFeeds(PAGE, '')).rejects.toThrow('status 404');
  });

  it('stops reading an endless page at the cap and still uses its head', async () => {
    const encoder = new TextEncoder();
    let sent = 0;
    let cancelled = false;
    respond(
      new ReadableStream({
        start: (c) =>
          c.enqueue(
            encoder.encode(
              '<link rel="alternate" type="application/rss+xml" href="/feed.xml">',
            ),
          ),
        pull: (c) => {
          const chunk = encoder.encode('x'.repeat(64 * 1024));
          sent += chunk.byteLength;
          c.enqueue(chunk);
        },
        cancel: () => {
          cancelled = true;
        },
      }),
    );

    const feeds = await discoverFeeds(PAGE, '');
    expect(feeds.map((f) => f.url)).toEqual(['https://example.com/feed.xml']);
    expect(cancelled).toBe(true);
    expect(sent).toBeLessThan(6 * 1024 * 1024);
  });
});
