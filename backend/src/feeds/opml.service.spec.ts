import { BadRequestException, ConflictException } from '@nestjs/common';
import { Source, SourceType } from './entities/source.entity';
import { Subscription } from './entities/subscription.entity';
import { FETCH_SPACING_MS } from './feeds.scheduler';
import { FeedsService } from './feeds.service';
import {
  OPML_MAX_FEEDS,
  OPML_MAX_NEW_FEEDS,
  OpmlService,
} from './opml.service';

/** Repositories in memory behind the real FeedsService. */
function createStore() {
  const sources: Source[] = [];
  const subscriptions: Subscription[] = [];
  const sourceRepository = {
    findOne: jest.fn(({ where }: any) =>
      Promise.resolve(
        sources.find((s) => s.url === where.url && !s.isPrivate) ?? null,
      ),
    ),
    save: jest.fn((source: Source) => {
      source.id = `source-${sources.length + 1}`;
      sources.push(source);
      return Promise.resolve(source);
    }),
  };
  const subscriptionRepository = {
    findOne: ({ where }: any) =>
      Promise.resolve(
        subscriptions.find(
          (s) => s.user.id === where.user.id && s.source.id === where.source.id,
        ) ?? null,
      ),
    find: ({ where }: any) =>
      Promise.resolve(subscriptions.filter((s) => s.user.id === where.user.id)),
    save: (subscription: Subscription) => {
      // The column is a simple-array: a comma inside a tag splits it in two.
      subscription.tags = subscription.tags.join(',').split(',');
      subscriptions.push(subscription);
      return Promise.resolve(subscription);
    },
  };
  const queue = { add: jest.fn().mockResolvedValue(undefined) };
  const feeds = new FeedsService(
    sourceRepository as any,
    subscriptionRepository as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    queue as any,
  );
  return { feeds, opml: new OpmlService(feeds), sourceRepository, queue };
}

const file = (body: string) =>
  Buffer.from(`<opml version="2.0"><body>${body}</body></opml>`);
const outline = (url: string, attributes = '') =>
  `<outline type="rss" text="Feed" xmlUrl="${url}" ${attributes}/>`;

describe('OpmlService', () => {
  let store: ReturnType<typeof createStore>;

  beforeEach(() => {
    store = createStore();
  });

  const listFeeds = async (userId: string) =>
    (await store.feeds.findAll(userId))
      .map(({ source, tags, customName }) => ({
        url: source.url,
        tags,
        customName,
        isPrivate: source.isPrivate,
      }))
      .sort((a, b) => a.url.localeCompare(b.url));

  const markAsFetched = async (url: string) => {
    const source = await store.sourceRepository.findOne({
      where: { url, isPrivate: false },
    });
    source!.lastFetchAt = new Date();
  };

  it('gives another user the same URLs, tags and names when an export is imported', async () => {
    await store.feeds.subscribe('ana', {
      url: 'https://a.example/rss?x=1&y="2"',
      name: 'Notícias <A> & 😀',
      tags: ['news', 'AI/ML', 'São Paulo'],
    });
    await store.feeds.subscribe('ana', { url: 'https://b.example/rss' });
    await store.feeds.subscribe('ana', {
      url: 'https://c.example/rss?token=secret',
      tags: ['work'],
      isPrivate: true,
    });

    const { opml, omitted } = await store.opml.exportFeeds('ana');
    const result = await store.opml.importFeeds('bia', Buffer.from(opml));

    expect(omitted).toBe(0);
    expect(result).toEqual({
      imported: 3,
      alreadySubscribed: 0,
      remaining: 0,
      rejected: [],
    });
    const exported = await listFeeds('ana');
    expect(exported.map((f) => f.tags)).toEqual([
      ['news', 'AI/ML', 'São Paulo'],
      ['default'],
      ['work'],
    ]);
    expect(await listFeeds('bia')).toEqual(exported);
  });

  it('keeps a private feed private, so its address is not shared with other users', async () => {
    await store.feeds.subscribe('ana', {
      url: 'https://c.example/rss?token=secret',
      isPrivate: true,
    });
    const { opml } = await store.opml.exportFeeds('ana');

    await store.opml.importFeeds('bia', Buffer.from(opml));

    const [ana] = await store.feeds.findAll('ana');
    const [bia] = await store.feeds.findAll('bia');
    expect(bia.source.isPrivate).toBe(true);
    expect(bia.source.id).not.toBe(ana.source.id);
  });

  it('leaves out sources that OPML cannot describe and counts them', async () => {
    await store.feeds.subscribe('ana', { url: 'https://a.example/rss' });
    await store.feeds.subscribe('ana', {
      url: 'https://scraped.example/',
      type: SourceType.SCRAPE,
    });

    const { opml, omitted } = await store.opml.exportFeeds('ana');

    expect(omitted).toBe(1);
    expect(opml).toContain('https://a.example/rss');
    expect(opml).not.toContain('scraped.example');
  });

  it('exports a feed whose name has characters that XML forbids', async () => {
    await store.feeds.subscribe('ana', {
      url: 'https://a.example/rss',
      name: 'Bad\u0001 name\ud800',
    });

    const { opml } = await store.opml.exportFeeds('ana');

    expect(opml).toContain('text="Bad name"');
  });

  it('rejects a loopback address like the subscribe endpoint does and imports the others', async () => {
    const result = await store.opml.importFeeds(
      'ana',
      file(
        outline('https://a.example/rss') +
          outline('http://127.0.0.1/') +
          outline('file:///etc/passwd') +
          outline('') +
          outline('https://b.example/rss'),
      ),
    );

    expect(result.imported).toBe(2);
    expect(result.rejected.map((r) => r.url)).toEqual([
      'http://127.0.0.1/',
      'file:///etc/passwd',
      '',
    ]);
    expect(result.rejected[0].reason).toContain('public http(s) URL');
    expect((await listFeeds('ana')).map((f) => f.url)).toEqual([
      'https://a.example/rss',
      'https://b.example/rss',
    ]);
  });

  it('goes on with the other feeds when one cannot be saved', async () => {
    store.sourceRepository.save.mockRejectedValueOnce(new Error('db error'));

    const result = await store.opml.importFeeds(
      'ana',
      file(outline('https://a.example/rss') + outline('https://b.example/rss')),
    );

    expect(result).toEqual({
      imported: 1,
      alreadySubscribed: 0,
      remaining: 0,
      rejected: [
        { url: 'https://a.example/rss', reason: 'could not be saved' },
      ],
    });
  });

  it('creates nothing when the same file is imported again, private feeds included', async () => {
    const opml = file(
      outline('https://a.example/rss') +
        outline('https://b.example/rss', 'feeder:private="true"'),
    );
    await store.opml.importFeeds('ana', opml);

    const again = await store.opml.importFeeds('ana', opml);

    expect(again).toEqual({
      imported: 0,
      alreadySubscribed: 2,
      remaining: 0,
      rejected: [],
    });
    expect(await listFeeds('ana')).toHaveLength(2);
  });

  it('turns the folders of other readers into tags and merges a repeated feed', async () => {
    const result = await store.opml.importFeeds(
      'ana',
      file(`
        <outline text="Tech, Dev">
          <outline title="Angular">${outline('https://a.example/rss')}</outline>
        </outline>
        <outline text="Favorites">${outline('https://a.example/rss', 'category="web"')}</outline>
        ${outline('https://b.example/rss')}`),
    );

    expect(result.imported).toBe(2);
    const [a, b] = await listFeeds('ana');
    expect([...a.tags].sort()).toEqual([
      'Angular',
      'Dev',
      'Favorites',
      'Tech',
      'web',
    ]);
    expect(b.tags).toEqual(['default']);
  });

  it('spaces the first fetches and dates new sources, so they do not crowd the scheduler', async () => {
    await store.feeds.subscribe('bia', { url: 'https://known.example/rss' });
    store.queue.add.mockClear();
    const before = Date.now();

    await store.opml.importFeeds(
      'ana',
      file(
        outline('https://known.example/rss') +
          outline('http://127.0.0.1/') +
          outline('https://new.example/rss'),
      ),
    );

    expect(store.queue.add.mock.calls.map((call) => call[2])).toEqual([
      { delay: 0 },
      { delay: FETCH_SPACING_MS },
    ]);
    const [known, created] = (await store.feeds.findAll('ana')).map(
      (s) => s.source,
    );
    expect(known.nextFetchAt).toBeUndefined();
    expect(created.nextFetchAt.getTime()).toBeGreaterThanOrEqual(
      before + FETCH_SPACING_MS,
    );
  });

  it('refuses a second import by the same user while one is running', async () => {
    const opml = file(
      outline('https://a.example/rss', 'feeder:private="true"'),
    );
    const first = store.opml.importFeeds('ana', opml);

    await expect(store.opml.importFeeds('ana', opml)).rejects.toThrow(
      ConflictException,
    );
    await first;

    expect(await listFeeds('ana')).toHaveLength(1);
    await expect(store.opml.importFeeds('ana', opml)).resolves.toMatchObject({
      alreadySubscribed: 1,
    });
  });

  it('does not fetch a feed that was already fetched, which would push back its schedule', async () => {
    await store.feeds.subscribe('bia', { url: 'https://known.example/rss' });
    await markAsFetched('https://known.example/rss');
    store.queue.add.mockClear();

    const result = await store.opml.importFeeds(
      'ana',
      file(outline('https://known.example/rss')),
    );
    expect(result.imported).toBe(1);
    expect(store.queue.add).not.toHaveBeenCalled();

    await store.feeds.subscribe('eva', { url: 'https://known.example/rss' });
    expect(store.queue.add).toHaveBeenCalledTimes(1);
  });

  it('does not make a new feed wait for the fetches that known feeds skip', async () => {
    await store.feeds.subscribe('bia', { url: 'https://known.example/rss' });
    await markAsFetched('https://known.example/rss');
    store.queue.add.mockClear();

    await store.opml.importFeeds(
      'ana',
      file(
        outline('https://known.example/rss') +
          outline('https://new.example/rss'),
      ),
    );

    expect(store.queue.add.mock.calls.map((call) => call[2])).toEqual([
      { delay: 0 },
    ]);
  });

  it('shortens a name that is too long instead of rejecting the feed', async () => {
    const result = await store.opml.importFeeds(
      'ana',
      file(
        `<outline text="${'n'.repeat(250)}" xmlUrl="https://a.example/rss"/>`,
      ),
    );

    expect(result.rejected).toEqual([]);
    expect((await listFeeds('ana'))[0].customName).toBe('n'.repeat(200));
  });

  it('recognises a private feed stored with spaces around its address', async () => {
    await store.feeds.subscribe('ana', {
      url: ' https://a.example/rss ',
      isPrivate: true,
    });
    const { opml } = await store.opml.exportFeeds('ana');

    const result = await store.opml.importFeeds('ana', Buffer.from(opml));

    expect(result).toMatchObject({ imported: 0, alreadySubscribed: 1 });
    expect(await listFeeds('ana')).toHaveLength(1);
  });

  it('imports a large file in parts: known and invalid feeds do not use up a part', async () => {
    const opml = file(
      outline('http://127.0.0.1/') +
        Array.from({ length: OPML_MAX_NEW_FEEDS + 2 }, (_, i) =>
          outline(`https://a.example/${i}`),
        ).join(''),
    );

    expect(await store.opml.importFeeds('ana', opml)).toMatchObject({
      imported: OPML_MAX_NEW_FEEDS,
      alreadySubscribed: 0,
      remaining: 2,
    });
    expect(await store.opml.importFeeds('ana', opml)).toMatchObject({
      imported: 2,
      alreadySubscribed: OPML_MAX_NEW_FEEDS,
      remaining: 0,
    });
  });

  it('stores nothing when the file lists more feeds than allowed', async () => {
    const outlines = Array.from({ length: OPML_MAX_FEEDS + 1 }, (_, i) =>
      outline(`https://a.example/${i}`),
    );

    await expect(
      store.opml.importFeeds('ana', file(outlines.join(''))),
    ).rejects.toThrow(BadRequestException);
    expect(await listFeeds('ana')).toEqual([]);
  });

  const entities = Array.from(
    { length: 12 },
    (_, i) => `<!ENTITY e${i + 1} "${`&e${i};`.repeat(10)}">`,
  ).join('');

  it.each([
    ['truncated XML', '<opml><body><outline'],
    ['an empty file', ''],
    ['another XML format', '<rss version="2.0"><channel/></rss>'],
    ['text', 'https://a.example/rss'],
    [
      'an element named like an xml2js internal',
      '<opml><body><_/></body></opml>',
    ],
    ['bytes that are not UTF-8', Buffer.from([0x3c, 0x61, 0xe9, 0x2f, 0x3e])],
    [
      'an entity bomb',
      `<!DOCTYPE opml [<!ENTITY e0 "lol">${entities}]><opml><body>${outline('https://a.example/&e12;')}</body></opml>`,
    ],
    [
      'an external entity',
      `<!DOCTYPE opml [<!ENTITY x SYSTEM "file:///etc/passwd">]><opml><body>${outline('https://a.example/&x;')}</body></opml>`,
    ],
  ])('answers 400 to %s', async (_name, content) => {
    await expect(
      store.opml.importFeeds('ana', Buffer.from(content)),
    ).rejects.toThrow(BadRequestException);
    expect(await listFeeds('ana')).toEqual([]);
  });

  it.each([
    ['one long declaration', `<!${'a'.repeat(128 * 1024)}>`],
    ['many shorter ones', `<!${'\u0390'.repeat(1_990)}>`.repeat(100)],
  ])('answers 400 at once to a file with %s', async (_name, content) => {
    const started = Date.now();
    await expect(store.opml.importFeeds('ana', file(content))).rejects.toThrow(
      BadRequestException,
    );
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('rejects at once a feed whose address has a very long host', async () => {
    const host = Array.from({ length: 170_000 }, (_, i) =>
      String.fromCharCode(0x4e00 + (i % 20_000)),
    ).join('');
    const started = Date.now();
    const result = await store.opml.importFeeds(
      'ana',
      file(outline(`https://${host}/`) + outline('https://a.example/rss')),
    );
    expect(result).toMatchObject({ imported: 1, rejected: [{}] });
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('rejects at once the feeds of a folder with a very long name', async () => {
    const feeds = Array.from({ length: 5_000 }, (_, i) =>
      outline(`https://a.example/${i}`),
    ).join('');
    const started = Date.now();
    const result = await store.opml.importFeeds(
      'ana',
      file(`<outline text="${'😀'.repeat(30_000)}">${feeds}</outline>`),
    );
    expect(result.rejected).toHaveLength(5_000);
    expect(result.rejected[0].reason).toContain('60 characters');
    expect(Date.now() - started).toBeLessThan(1_500);
  });

  it('survives a file made of nested folders only', async () => {
    const depth = 15_000;
    const folders = Array.from(
      { length: depth },
      (_, i) => `<outline text="f${i}">`,
    );

    const started = Date.now();
    const result = await store.opml.importFeeds(
      'ana',
      file(
        folders.join('') +
          outline('https://a.example/rss') +
          '</outline>'.repeat(depth),
      ),
    );

    expect(result.rejected).toHaveLength(1);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
