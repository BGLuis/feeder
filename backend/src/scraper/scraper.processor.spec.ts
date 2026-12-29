import { getQueueToken } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { DataSource } from 'typeorm';
import { AlertsService } from '../alerts/alerts.service';
import { encryptSecret } from '../common/crypto/secret-box';
import { Article } from '../feeds/entities/article.entity';
import { Source, SourceType } from '../feeds/entities/source.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import { Webhook } from '../webhooks/entities/webhook.entity';
import { ScraperProcessor } from './scraper.processor';

const parseStringMock = jest.fn();
jest.mock('rss-parser', () =>
  jest.fn().mockImplementation(() => ({ parseString: parseStringMock })),
);

const launchMock = jest.fn();
jest.mock('playwright', () => ({
  chromium: { launch: (...a: any[]) => launchMock(...a) },
}));

const safeFetchMock = jest.fn();
const assertUrlAllowedMock = jest.fn();
jest.mock('../common/net/ssrf-guard', () => {
  const actual = jest.requireActual('../common/net/ssrf-guard');
  return {
    ...actual,
    safeFetch: (...a: any[]) => safeFetchMock(...a),
    assertUrlAllowed: (...a: any[]) => assertUrlAllowedMock(...a),
  };
});

function feedResponse(xml = '<rss/>', headers: Record<string, string> = {}) {
  return {
    ok: true,
    status: 200,
    url: 'https://feed.example/rss',
    headers: new Headers(headers),
    arrayBuffer: async () => Buffer.from(xml),
  };
}

describe('ScraperProcessor', () => {
  let processor: ScraperProcessor;
  let articleRepo: any;
  let sourceRepo: any;
  let subRepo: any;
  let webhookRepo: any;
  let webhooksQueue: any;
  let intelligenceQueue: any;
  let alertsService: any;
  let customFeedQb: any;
  let dataSource: any;
  let webhookQb: any;

  const rssSource: Source = {
    id: 'src-1',
    url: 'https://feed.example/rss',
    name: 'Example',
    type: SourceType.RSS,
    isPrivate: false,
    selectors: null,
    consecutiveMisses: 0,
    lastError: null,
    lastErrorAt: null,
    etag: null,
    lastModified: null,
  } as unknown as Source;

  beforeEach(async () => {
    rssSource.consecutiveMisses = 0;
    rssSource.lastError = null;
    rssSource.lastErrorAt = null;
    rssSource.etag = null;
    rssSource.lastModified = null;

    assertUrlAllowedMock.mockResolvedValue(new URL(rssSource.url));
    safeFetchMock.mockResolvedValue(feedResponse());
    parseStringMock.mockResolvedValue({ items: [] });

    articleRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest
        .fn()
        .mockImplementation((a) =>
          Promise.resolve({ ...a, id: a.id ?? 'a-1' }),
        ),
      find: jest.fn().mockResolvedValue([]),
    };
    sourceRepo = {
      findOne: jest.fn().mockResolvedValue(rssSource),
      save: jest.fn().mockImplementation((s) => Promise.resolve(s)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    subRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
    };
    webhookQb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    webhookRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(webhookQb),
    };
    webhooksQueue = { add: jest.fn() };
    intelligenceQueue = { add: jest.fn() };
    alertsService = {
      evaluateForArticle: jest.fn().mockResolvedValue([]),
      createNotification: jest.fn().mockResolvedValue(undefined),
    };
    customFeedQb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    const customFeedRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(customFeedQb),
    };
    dataSource = {
      entityMetadatas: [
        { name: 'CustomFeed', tableName: 'custom_feed', target: 'CustomFeed' },
      ],
      getRepository: jest.fn((target: string) =>
        target === 'CustomFeed' ? customFeedRepo : null,
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ScraperProcessor,
        { provide: getRepositoryToken(Article), useValue: articleRepo },
        { provide: getRepositoryToken(Source), useValue: sourceRepo },
        {
          provide: getRepositoryToken(Subscription),
          useValue: subRepo,
        },
        { provide: getRepositoryToken(Webhook), useValue: webhookRepo },
        { provide: getQueueToken('webhooks'), useValue: webhooksQueue },
        { provide: getQueueToken('intelligence'), useValue: intelligenceQueue },
        { provide: AlertsService, useValue: alertsService },
        { provide: DataSource, useValue: dataSource },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();

    processor = module.get(ScraperProcessor);
  });

  afterEach(() => jest.clearAllMocks());

  const job = (data: any, attemptsMade = 0, attempts = 1) =>
    ({
      id: 'j1',
      data,
      attemptsMade,
      opts: { attempts },
    }) as unknown as Job<any, any, string>;

  it('returns early when the source is unknown', async () => {
    sourceRepo.findOne.mockResolvedValueOnce(null);
    await processor.process(job({ sourceId: 'missing', url: 'x' }));
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it('runs the SSRF check before fetching an RSS feed', async () => {
    assertUrlAllowedMock.mockRejectedValueOnce(new Error('blocked'));
    await expect(
      processor.process(job({ sourceId: 'src-1', url: rssSource.url })),
    ).rejects.toThrow('blocked');
    expect(safeFetchMock).not.toHaveBeenCalled();
  });

  it('dedupes RSS items by (url, source) using In() batch existence check', async () => {
    parseStringMock.mockResolvedValue({
      items: [
        {
          title: 'A',
          link: 'https://feed.example/a',
          pubDate: 'not-a-date',
        },
        { title: 'B', link: 'https://feed.example/b' },
      ],
    });
    // A already stored in database
    articleRepo.find.mockResolvedValueOnce([{ url: 'https://feed.example/a' }]);

    const res = await processor.process(
      job({ sourceId: 'src-1', url: rssSource.url }),
    );

    const existenceCalls = articleRepo.find.mock.calls.filter(
      (c: any) => c[0]?.where?.url,
    );
    expect(existenceCalls).toHaveLength(1);
    expect(articleRepo.save).toHaveBeenCalledTimes(1);
    const savedB = articleRepo.save.mock.calls[0][0] as Article;
    expect(savedB.url).toBe('https://feed.example/b');
    expect(res).toEqual({ newArticles: 1 });
  });

  it('falls back to now for an unparseable pubDate', async () => {
    parseStringMock.mockResolvedValue({
      items: [
        {
          title: 'A',
          link: 'https://feed.example/a',
          pubDate: 'garbage',
        },
      ],
    });

    await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

    const saved = articleRepo.save.mock.calls[0][0] as Article;
    expect(Number.isFinite(saved.publishedAt.getTime())).toBe(true);
  });

  it('rejects a javascript: image url', async () => {
    parseStringMock.mockResolvedValue({
      items: [
        {
          title: 'A',
          link: 'https://feed.example/a',
          enclosure: {
            url: 'javascript:alert(1)',
            type: 'image/png',
          },
        },
      ],
    });

    await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

    const saved = articleRepo.save.mock.calls[0][0] as Article;
    expect(saved.imageUrl).toBeNull();
  });

  describe('issue #5: failure handling & error tracking', () => {
    it('moves nextFetchAt forward and stores lastError when run() rejects', async () => {
      assertUrlAllowedMock.mockRejectedValueOnce(
        new Error('connection refused'),
      );

      await expect(
        processor.process(job({ sourceId: 'src-1', url: rssSource.url })),
      ).rejects.toThrow('connection refused');

      expect(sourceRepo.update).toHaveBeenCalledWith(
        'src-1',
        expect.objectContaining({
          lastError: 'connection refused',
          lastErrorAt: expect.any(Date),
          nextFetchAt: expect.any(Date),
          consecutiveMisses: 1,
        }),
      );
      const updatePayload = sourceRepo.update.mock.calls[0][1];
      expect(updatePayload.nextFetchAt.getTime()).toBeGreaterThan(
        Date.now() + 60 * 60 * 1000,
      );
    });

    it('clears lastError on a following successful run', async () => {
      const sourceWithError = {
        ...rssSource,
        lastError: 'previous error message',
        lastErrorAt: new Date(Date.now() - 60000),
      };
      sourceRepo.findOne.mockResolvedValueOnce(sourceWithError);
      parseStringMock.mockResolvedValueOnce({ items: [] });

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(sourceRepo.update).toHaveBeenCalledWith('src-1', {
        lastError: null,
        lastErrorAt: null,
      });
    });

    it('times out after JOB_TIMEOUT_MS when work hangs, stores lastError, and rejects', async () => {
      jest.useFakeTimers();
      try {
        jest
          .spyOn(processor as any, 'run')
          .mockImplementation(() => new Promise(() => {}));

        const promise = processor.process(
          job({ sourceId: 'src-1', url: rssSource.url }),
        );
        promise.catch(() => undefined);

        await jest.advanceTimersByTimeAsync(95_000);

        await expect(promise).rejects.toThrow(/timed out after 90000ms/);

        expect(sourceRepo.update).toHaveBeenCalledWith(
          'src-1',
          expect.objectContaining({
            lastError: expect.stringContaining('timed out after 90000ms'),
            lastErrorAt: expect.any(Date),
            nextFetchAt: expect.any(Date),
          }),
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('only records error without incrementing misses on non-final BullMQ attempts', async () => {
      assertUrlAllowedMock.mockRejectedValueOnce(new Error('temporary outage'));
      sourceRepo.findOne.mockResolvedValueOnce({
        ...rssSource,
        consecutiveMisses: 0,
      });

      // Attempt 1 of 3 (attemptsMade = 0): non-final attempt
      await expect(
        processor.process(job({ sourceId: 'src-1', url: rssSource.url }, 0, 3)),
      ).rejects.toThrow('temporary outage');

      expect(sourceRepo.update).toHaveBeenCalledWith('src-1', {
        lastError: 'temporary outage',
        lastErrorAt: expect.any(Date),
      });
      expect(sourceRepo.update).not.toHaveBeenCalledWith(
        'src-1',
        expect.objectContaining({
          consecutiveMisses: expect.anything(),
        }),
      );
    });

    it('increments misses and computes backoff on the final BullMQ attempt', async () => {
      assertUrlAllowedMock.mockRejectedValueOnce(
        new Error('persistent outage'),
      );
      sourceRepo.findOne.mockResolvedValueOnce({
        ...rssSource,
        consecutiveMisses: 0,
      });

      // Attempt 3 of 3 (attemptsMade = 2): final attempt
      await expect(
        processor.process(job({ sourceId: 'src-1', url: rssSource.url }, 2, 3)),
      ).rejects.toThrow('persistent outage');

      expect(sourceRepo.update).toHaveBeenCalledWith('src-1', {
        lastError: 'persistent outage',
        lastErrorAt: expect.any(Date),
        consecutiveMisses: 1,
        nextFetchAt: expect.any(Date),
      });
    });

    it('treats undefined attemptsMade as attempt 0 and final when attempts is 1', async () => {
      assertUrlAllowedMock.mockRejectedValueOnce(
        new Error('single attempt outage'),
      );
      sourceRepo.findOne.mockResolvedValueOnce({
        ...rssSource,
        consecutiveMisses: 0,
      });

      const jobWithoutAttemptsMade = {
        id: 'j-no-attempts',
        data: { sourceId: 'src-1', url: rssSource.url },
        opts: { attempts: 1 },
      } as unknown as Job<any, any, string>;

      await expect(processor.process(jobWithoutAttemptsMade)).rejects.toThrow(
        'single attempt outage',
      );

      expect(sourceRepo.update).toHaveBeenCalledWith('src-1', {
        lastError: 'single attempt outage',
        lastErrorAt: expect.any(Date),
        consecutiveMisses: 1,
        nextFetchAt: expect.any(Date),
      });
    });

    it('dispatches webhooks for articles saved before a job timeout', async () => {
      jest.useFakeTimers();
      try {
        const item1 = {
          id: 'art-1',
          url: 'https://feed.example/art-1',
        };
        parseStringMock.mockResolvedValueOnce({
          items: [
            {
              title: 'Saved First',
              link: 'https://feed.example/art-1',
            },
            {
              title: 'Pending Second',
              link: 'https://feed.example/art-2',
            },
          ],
        });
        subRepo.find.mockResolvedValueOnce([
          {
            id: 'sub-1',
            tags: ['default'],
            user: { id: 'u1' },
          },
        ]);
        webhookRepo.createQueryBuilder.mockReturnValue({
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([
            {
              id: 'wh-1',
              url: 'https://hook.example',
              isActive: true,
              triggerType: 'ALL',
              user: { id: 'u1' },
            },
          ]),
        });

        const origRun = (processor as any).run.bind(processor);
        jest
          .spyOn(processor as any, 'run')
          .mockImplementation(async (j, s, signal, savedArticles: any) => {
            articleRepo.save.mockImplementationOnce(async () => item1);
            articleRepo.save.mockImplementationOnce(
              () => new Promise(() => {}),
            );
            return origRun(j, s, signal, savedArticles);
          });

        const promise = processor.process(
          job({ sourceId: 'src-1', url: rssSource.url }),
        );
        promise.catch(() => undefined);

        await jest.advanceTimersByTimeAsync(95_000);

        await expect(promise).rejects.toThrow(/timed out after 90000ms/);

        // Webhook was dispatched for art-1 before the job threw
        expect(webhooksQueue.add).toHaveBeenCalledWith(
          'dispatch',
          expect.objectContaining({
            targetUrl: 'https://hook.example',
            payload: expect.objectContaining({
              article: expect.objectContaining({
                url: 'https://feed.example/art-1',
              }),
            }),
          }),
        );
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('issue #6: private feed authentication', () => {
    it('loads decrypted authStorageState from subscription when private source has none in job', async () => {
      const privateSource = {
        ...rssSource,
        isPrivate: true,
        type: SourceType.SCRAPE,
        selectors: { item: '.post' },
      };
      sourceRepo.findOne.mockResolvedValueOnce(privateSource);
      assertUrlAllowedMock.mockResolvedValue(
        new URL('https://private.example'),
      );

      const storageObj = {
        cookies: [{ name: 'auth', value: 'token123' }],
      };
      subRepo.findOne.mockResolvedValueOnce({
        authStorageState: encryptSecret(JSON.stringify(storageObj)),
      });

      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        waitForSelector: jest.fn().mockResolvedValue(undefined),
        $$: jest.fn().mockResolvedValue([]),
      };
      const context = {
        newPage: jest.fn().mockResolvedValue(page),
        setDefaultTimeout: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      };
      const browser = {
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue(context),
        close: jest.fn().mockResolvedValue(undefined),
      };
      launchMock.mockResolvedValue(browser);

      await processor.process(
        job({ sourceId: 'src-1', url: 'https://private.example' }),
      );

      expect(subRepo.findOne).toHaveBeenCalledWith({
        where: { source: { id: 'src-1' } },
      });
      expect(browser.newContext).toHaveBeenCalledWith(
        expect.objectContaining({ storageState: storageObj }),
      );
    });

    it('never gives storage state to a public source', async () => {
      const publicSource = {
        ...rssSource,
        isPrivate: false,
        type: SourceType.SCRAPE,
        selectors: { item: '.post' },
      };
      sourceRepo.findOne.mockResolvedValueOnce(publicSource);
      assertUrlAllowedMock.mockResolvedValue(new URL('https://public.example'));

      const storageObj = { cookies: [{ name: 'auth', value: 'secret' }] };

      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        waitForSelector: jest.fn().mockResolvedValue(undefined),
        $$: jest.fn().mockResolvedValue([]),
      };
      const context = {
        newPage: jest.fn().mockResolvedValue(page),
        setDefaultTimeout: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      };
      const browser = {
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue(context),
        close: jest.fn().mockResolvedValue(undefined),
      };
      launchMock.mockResolvedValue(browser);

      await processor.process(
        job({
          sourceId: 'src-1',
          url: 'https://public.example',
          authStorageState: encryptSecret(JSON.stringify(storageObj)),
        }),
      );

      expect(browser.newContext).toHaveBeenCalledWith(
        expect.not.objectContaining({
          storageState: expect.anything(),
        }),
      );
    });
  });

  describe('issue #7: column limits handling', () => {
    it('saves an item with a 512-character title and includes it in result', async () => {
      const longTitle = 'T'.repeat(512);
      parseStringMock.mockResolvedValue({
        items: [
          {
            title: longTitle,
            link: 'https://feed.example/long-title',
          },
        ],
      });

      const res = await processor.process(
        job({ sourceId: 'src-1', url: rssSource.url }),
      );

      expect(articleRepo.save).toHaveBeenCalledTimes(1);
      const saved = articleRepo.save.mock.calls[0][0] as Article;
      expect(saved.title).toBe(longTitle);
      expect(saved.title.length).toBe(512);
      expect(res).toEqual({ newArticles: 1 });
    });

    it('skips an item whose link exceeds 700 characters with a warning', async () => {
      const longUrl = 'https://feed.example/' + 'x'.repeat(700);
      const warn = jest.spyOn((processor as any).logger, 'warn');
      parseStringMock.mockResolvedValue({
        items: [
          { title: 'Too Long Link', link: longUrl },
          {
            title: 'Normal Link',
            link: 'https://feed.example/normal',
          },
        ],
      });

      const res = await processor.process(
        job({ sourceId: 'src-1', url: rssSource.url }),
      );

      expect(articleRepo.save).toHaveBeenCalledTimes(1);
      const saved = articleRepo.save.mock.calls[0][0] as Article;
      expect(saved.url).toBe('https://feed.example/normal');
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('exceeding 700 characters'),
      );
      expect(res).toEqual({ newArticles: 1 });
    });

    it('saveArticle defensively skips an article with URL > 700 chars without calling repository save', async () => {
      const longUrl = 'https://site.example/' + 'y'.repeat(700);
      const article = new Article();
      article.url = longUrl;
      article.title = 'Defensive test';

      const result = await (processor as any).saveArticle(article, rssSource);

      expect(result).toBeNull();
      expect(articleRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('issue #9: RSS loop bounded processing & timestamps', () => {
    it('aborts the signal after the first item and asserts no further save call', async () => {
      parseStringMock.mockResolvedValue({
        items: [
          { title: 'First', link: 'https://feed.example/first' },
          { title: 'Second', link: 'https://feed.example/second' },
          { title: 'Third', link: 'https://feed.example/third' },
        ],
      });

      const origRun = (processor as any).run.bind(processor);
      jest
        .spyOn(processor as any, 'run')
        .mockImplementation(async (j, s, signal) => {
          // Abort signal after first save inside processRss
          articleRepo.save.mockImplementationOnce(async (a: any) => {
            Object.defineProperty(signal, 'aborted', {
              value: true,
              configurable: true,
            });
            return { id: 'a-1', ...a };
          });
          return origRun(j, s, signal);
        });

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(articleRepo.save).toHaveBeenCalledTimes(1);
    });

    it('caps a feed of 200 items at MAX_ITEMS saves and makes one existence query', async () => {
      const items = Array.from({ length: 200 }, (_, i) => ({
        title: `Item ${i}`,
        link: `https://feed.example/item-${i}`,
      }));
      parseStringMock.mockResolvedValue({ items });

      const res = await processor.process(
        job({ sourceId: 'src-1', url: rssSource.url }),
      );

      const existenceCalls = articleRepo.find.mock.calls.filter(
        (c: any) => c[0]?.where?.url,
      );
      expect(existenceCalls).toHaveLength(1);
      expect(articleRepo.save).toHaveBeenCalledTimes(50); // MAX_ITEMS = 50
      expect(res).toEqual({ newArticles: 50 });
    });

    it('keeps the newest items of a feed that lists the oldest first', async () => {
      const items = Array.from({ length: 124 }, (_, i) => ({
        title: `Post ${i}`,
        link: `https://feed.example/thread#p${i}`,
        pubDate: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
      }));
      parseStringMock.mockResolvedValue({ items });

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      const saved = articleRepo.save.mock.calls.map((c: any) => c[0].title);
      expect(saved).toHaveLength(50);
      expect(saved[0]).toBe('Post 123');
      expect(saved[49]).toBe('Post 74');
    });

    it.each([
      ['small', '125/170000000001s.png', '170000000001.png'],
      ['medium', '250/170000000001m.jpg', '170000000001.jpg'],
    ])(
      'saves the full-size image of a %s imageboard thumbnail',
      async (_size, thumb, full) => {
        const sha = '0123456789abcdef'.repeat(2) + '01234567';
        parseStringMock.mockResolvedValue({
          items: [
            {
              title: 'Post',
              link: 'https://board.example/b/t1.html#p2',
              content: `<img src="https://board.example/!thumbs/${sha}/${thumb}">`,
            },
          ],
        });

        await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

        const saved = articleRepo.save.mock.calls[0][0] as Article;
        expect(saved.imageUrl).toBe(
          `https://board.example/!media/${sha}/${full}`,
        );
      },
    );

    it('calculateNextFetch calls update with only the three scheduling fields', async () => {
      parseStringMock.mockResolvedValue({ items: [] });

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(sourceRepo.update).toHaveBeenCalledWith('src-1', {
        lastFetchAt: expect.any(Date),
        consecutiveMisses: expect.any(Number),
        nextFetchAt: expect.any(Date),
      });
    });

    it('deduplicates links repeated within the same feed and case-insensitively', async () => {
      parseStringMock.mockResolvedValueOnce({
        items: [
          { title: 'Item 1', link: 'https://feed.example/item-1' },
          {
            title: 'Item 1 Repeat',
            link: 'https://feed.example/item-1',
          },
          {
            title: 'Item 1 Case',
            link: 'https://feed.example/ITEM-1',
          },
          { title: 'Item 2', link: 'https://feed.example/item-2' },
        ],
      });
      articleRepo.find.mockResolvedValueOnce([]);

      const res = await processor.process(
        job({ sourceId: 'src-1', url: rssSource.url }),
      );

      // Only item-1 and item-2 should be saved
      expect(articleRepo.save).toHaveBeenCalledTimes(2);
      expect(res).toEqual({ newArticles: 2 });
    });

    it('clamps future pubDate so publishedAt is <= now', async () => {
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      parseStringMock.mockResolvedValue({
        items: [
          {
            title: 'Future Item',
            link: 'https://feed.example/future',
            pubDate: tomorrow.toISOString(),
          },
        ],
      });

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      const saved = articleRepo.save.mock.calls[0][0] as Article;
      expect(saved.publishedAt.getTime()).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('calculateNextFetch', () => {
    it('resets consecutiveMisses to 0 when new posts were found', async () => {
      parseStringMock.mockResolvedValueOnce({
        items: [{ title: 'New Item', link: 'https://feed.example/new' }],
      });
      sourceRepo.findOne.mockResolvedValueOnce({
        ...rssSource,
        consecutiveMisses: 4,
      });

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(sourceRepo.update).toHaveBeenCalledWith(
        'src-1',
        expect.objectContaining({
          consecutiveMisses: 0,
          nextFetchAt: expect.any(Date),
          lastFetchAt: expect.any(Date),
        }),
      );
    });

    it('increments misses and stays finite when there are no articles', async () => {
      parseStringMock.mockResolvedValueOnce({ items: [] });
      sourceRepo.findOne.mockResolvedValueOnce({
        ...rssSource,
        consecutiveMisses: 2,
      });

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(sourceRepo.update).toHaveBeenCalledWith(
        'src-1',
        expect.objectContaining({
          consecutiveMisses: 3,
          nextFetchAt: expect.any(Date),
          lastFetchAt: expect.any(Date),
        }),
      );
    });
  });

  describe('webhook fan-out', () => {
    it('escapes scraped values so a quote in the url cannot break the payload JSON', async () => {
      parseStringMock.mockResolvedValue({
        items: [
          {
            title: 'T',
            link: 'https://feed.example/a"evil',
            content: 'c',
          },
        ],
      });
      subRepo.find.mockResolvedValue([
        { user: { id: 'u1' }, tags: ['default'] },
      ]);
      webhookQb.getMany.mockResolvedValue([
        {
          id: 'w1',
          url: 'https://hook.example',
          secret: 's'.repeat(16),
          triggerType: 'ALL',
          user: { id: 'u1' },
          payloadTemplate: '',
        },
      ]);

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(webhooksQueue.add).toHaveBeenCalledWith(
        'dispatch',
        expect.objectContaining({
          targetUrl: 'https://hook.example',
          payload: expect.objectContaining({ event: 'new_article' }),
        }),
      );
    });

    describe('payload template', () => {
      const dispatchWith = async (payloadTemplate: string) => {
        parseStringMock.mockResolvedValue({
          items: [
            {
              title: 'Say "hi"',
              link: 'https://feed.example/a',
              content: 'line one\nline two',
              enclosure: {
                url: 'https://feed.example/a.jpg',
                type: 'image/jpeg',
              },
            },
          ],
        });
        subRepo.find.mockResolvedValue([{ user: { id: 'u1' }, tags: [] }]);
        webhookQb.getMany.mockResolvedValue([
          {
            id: 'w1',
            url: 'https://hook.example',
            secret: 's'.repeat(16),
            triggerType: 'ALL',
            user: { id: 'u1' },
            payloadTemplate,
          },
        ]);
        await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));
      };

      it('fills every placeholder of a custom template with the escaped article values', async () => {
        await dispatchWith(
          '{"t":"{{item.title}}","u":"{{item.url}}","c":"{{item.content}}","i":"{{item.imageUrl}}","f":"{{feed.name}}","again":"{{item.title}}"}',
        );

        expect(webhooksQueue.add).toHaveBeenCalledTimes(1);
        expect(webhooksQueue.add.mock.calls[0][1].payload).toEqual({
          t: 'Say "hi"',
          u: 'https://feed.example/a',
          c: 'line one\nline two',
          i: 'https://feed.example/a.jpg',
          f: rssSource.name,
          again: 'Say "hi"',
        });
      });

      it('sends the default payload when the webhook has no template', async () => {
        await dispatchWith('');

        expect(webhooksQueue.add.mock.calls[0][1].payload).toEqual({
          event: 'new_article',
          feed: rssSource.name,
          article: {
            title: 'Say "hi"',
            url: 'https://feed.example/a',
            image: 'https://feed.example/a.jpg',
          },
        });
      });

      it('skips a webhook whose template is not valid JSON', async () => {
        await dispatchWith('{"t": {{item.title}}');

        expect(webhooksQueue.add).not.toHaveBeenCalled();
      });
    });

    it('leaves out the articles that the filter of the subscriber hides', async () => {
      webhookQb.getMany.mockResolvedValue([
        { id: 'w1', user: { id: 'u1' }, triggerType: 'ALL', url: 'https://x' },
      ]);
      const sub = {
        user: { id: 'u1' },
        filterHasImage: true,
        filterKeywords: ['promoção'],
      };
      const article = (title: string, imageUrl: string | null) => ({
        kind: 'ARTICLE',
        title,
        url: `https://feed.example/${title}`,
        imageUrl,
      });

      await (processor as any).dispatchWebhooks(
        [
          article('PROMOCAO', 'https://img'),
          article('promoção sem imagem', null),
          article('outra', 'https://img'),
        ],
        rssSource,
        [sub],
      );

      expect(webhooksQueue.add).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(webhooksQueue.add.mock.calls[0])).toContain(
        'PROMOCAO',
      );
    });

    it('does not fan out to webhooks whose owner is not a subscriber', async () => {
      parseStringMock.mockResolvedValue({
        items: [{ title: 'T', link: 'https://feed.example/a' }],
      });
      subRepo.find.mockResolvedValue([{ user: { id: 'u1' }, tags: [] }]);
      webhookQb.getMany.mockResolvedValue([]); // filtered out by the SQL WHERE

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));
      expect(webhooksQueue.add).not.toHaveBeenCalled();
    });
  });

  describe('custom script isolation', () => {
    it('never injects authStorageState into the script browser context', async () => {
      const scriptSource = {
        ...rssSource,
        type: SourceType.SCRAPE,
        selectors: { script: 'return [];' },
      };
      sourceRepo.findOne.mockResolvedValue(scriptSource);
      assertUrlAllowedMock.mockResolvedValue(new URL('https://site.example'));

      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        evaluate: jest.fn().mockResolvedValue([]),
      };
      const context = {
        newPage: jest.fn().mockResolvedValue(page),
        setDefaultTimeout: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      };
      const browser = {
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue(context),
        close: jest.fn().mockResolvedValue(undefined),
      };
      launchMock.mockResolvedValue(browser);

      await processor.process(
        job({
          sourceId: 'src-1',
          url: 'https://site.example',
          authStorageState: 'v1.something',
        }),
      );

      expect(browser.newContext).toHaveBeenCalledWith(
        expect.not.objectContaining({
          storageState: expect.anything(),
        }),
      );
    });
  });

  describe('hostile content', () => {
    const TIME_LIMIT_MS = 3_000;
    const SIZE = 256 * 1024;
    const fill = (part: string, size: number) =>
      part.repeat(size / part.length);
    const queryKeys = (count: number) =>
      Array.from({ length: count }, (_, i) => `k${i}=1`).join('&');
    const longImages: [string, string][] = [
      ['nested URLs', fill('https://a.example/?u=', SIZE)],
      ['many query keys', `https://a.example/?${queryKeys(20_000)}`],
    ];
    const longHost = Array.from({ length: 1_000_000 }, (_, i) =>
      String.fromCharCode(0x4e00 + (i % 20_000)),
    ).join('');

    const processWithin = async (source: Source, url: string) => {
      sourceRepo.findOne.mockResolvedValueOnce(source);
      const start = performance.now();
      await processor.process(job({ sourceId: source.id, url }));
      expect(performance.now() - start).toBeLessThan(TIME_LIMIT_MS);
      return articleRepo.save.mock.calls[0][0] as Article;
    };

    const processFeed = async (description: string) => {
      const Parser = jest.requireActual('rss-parser');
      parseStringMock.mockImplementationOnce((xml: string) =>
        new Parser().parseString(xml),
      );
      safeFetchMock.mockResolvedValueOnce(
        feedResponse(
          `<rss version="2.0"><channel><item><title>A</title><link>https://feed.example/a</link><description><![CDATA[${description}]]></description></item></channel></rss>`,
        ),
      );
      return processWithin(rssSource, rssSource.url);
    };

    it('saves an item whose tags are never closed', async () => {
      const saved = await processFeed(`Text ${fill('<img ', SIZE)}`);
      expect(saved.content).toMatch(/^Text <img/);
    });

    it.each(longImages)('drops an image with %s', async (_name, image) => {
      const saved = await processFeed(`Text <img src="${image}">`);
      expect(saved.content).toBe('Text');
      expect(saved.imageUrl).toBeNull();
    });

    it.each(longImages)('drops an og:image with %s', async (_name, image) => {
      safeFetchMock.mockImplementation(async (url: string) =>
        feedResponse(
          url === 'https://feed.example/a'
            ? `<meta property="og:image" content="${image.slice(0, 200_000)}">`
            : '',
        ),
      );
      expect((await processFeed('Text')).imageUrl).toBeNull();
    });

    it('skips an API item whose address has a very long host', async () => {
      const url = 'https://api.example/items';
      safeFetchMock.mockResolvedValueOnce(
        feedResponse(
          JSON.stringify([
            { title: 'A', url: `https://${longHost}/` },
            { title: 'B', url: '/b' },
          ]),
        ),
      );
      const saved = await processWithin(
        { ...rssSource, id: 'api-1', url, type: 'API' as any, apiConfig: {} },
        url,
      );
      expect(saved.title).toBe('B');
    });

    it('reads a digest whose images all have a slow host', async () => {
      // Out of order, the letters of a host take longer to convert.
      const host = (seed: number) =>
        Array.from({ length: 4_000 }, (_, i) =>
          String.fromCharCode(0x4e00 + ((i * 7_919 + seed) % 20_000)),
        ).join('');
      const items = Array.from(
        { length: 300 },
        (_, i) =>
          `<item><title>${i}</title><link>https://feed.example/${i}</link><description><![CDATA[<img src="https://a.example/?u=https://${host(i)}/">]]></description></item>`,
      );
      const Parser = jest.requireActual('rss-parser');
      parseStringMock.mockImplementationOnce((xml: string) =>
        new Parser().parseString(xml),
      );
      safeFetchMock.mockResolvedValueOnce(
        feedResponse(
          `<rss version="2.0"><channel>${items.join('')}</channel></rss>`,
        ),
      );
      await processWithin(
        { ...rssSource, deliveryMode: 'DIGEST' as any },
        rssSource.url,
      );
    });

    it.each(longImages)('drops an API image with %s', async (_name, image) => {
      const url = 'https://api.example/items';
      safeFetchMock.mockResolvedValueOnce(
        feedResponse(
          JSON.stringify([
            {
              title: 'A',
              url: 'https://api.example/a',
              content: fill('<', SIZE),
              image,
            },
          ]),
        ),
      );
      const saved = await processWithin(
        {
          ...rssSource,
          id: 'api-1',
          url,
          type: 'API' as any,
          apiConfig: {},
        },
        url,
      );
      expect(saved.imageUrl).toBeNull();
    });
  });

  describe('SourceType.API mode', () => {
    it('fetches JSON via safeFetch with decrypted headers, POST body, and dot-path/urlTemplate mapping', async () => {
      const apiSource = {
        ...rssSource,
        id: 'api-1',
        name: 'HN API',
        url: 'https://api.example/query',
        type: 'API' as any,
        apiConfig: {
          method: 'POST',
          headers: encryptSecret(
            JSON.stringify({ Authorization: 'Bearer top-secret-token' }),
          ),
          body: { query: 'rust' },
          itemsPath: 'data.items',
          idPath: 'objectID',
          titlePath: 'headline',
          urlTemplate: 'https://api.example/stories/{{id}}',
          contentPath: 'meta.summary',
          imagePath: 'meta.cover',
          datePath: 'createdAt',
        },
      } as unknown as Source;

      sourceRepo.findOne.mockResolvedValueOnce(apiSource);
      assertUrlAllowedMock.mockResolvedValue(
        new URL('https://api.example/query'),
      );
      safeFetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        arrayBuffer: async () =>
          Buffer.from(
            JSON.stringify({
              data: {
                items: [
                  {
                    objectID: '42',
                    headline: 'Rust Async Patterns',
                    meta: {
                      summary: '<p>Deep dive</p>',
                      cover: '/img/rust.png',
                    },
                    createdAt: '2026-01-10T12:00:00Z',
                  },
                ],
              },
            }),
          ),
      });

      const res = await processor.process(
        job({ sourceId: 'api-1', url: 'https://api.example/query' }),
      );

      expect(res).toEqual({ newArticles: 1 });
      const [fetchUrl, fetchInit] = safeFetchMock.mock.calls[0];
      expect(fetchUrl).toBe('https://api.example/query');
      expect(fetchInit.method).toBe('POST');
      expect(fetchInit.headers.Authorization).toBe('Bearer top-secret-token');
      expect(fetchInit.body).toBe(JSON.stringify({ query: 'rust' }));

      const saved = articleRepo.save.mock.calls[0][0] as Article;
      expect(saved.title).toBe('Rust Async Patterns');
      expect(saved.url).toBe('https://api.example/stories/42');
      expect(saved.content).toBe('Deep dive');
      expect(saved.imageUrl).toBe('https://api.example/img/rust.png');
    });
  });

  describe('@attr CSS selectors and url/imageUrl aliases', () => {
    it('extracts url, imageUrl, and @attr attributes in runItemSelectors', async () => {
      const scrapeSource = {
        ...rssSource,
        id: 'scr-1',
        type: SourceType.SCRAPE,
        selectors: {
          item: 'article.card',
          title: 'h2',
          url: 'h2 a@href',
          content: 'p.excerpt',
          imageUrl: 'img@data-src',
          date: 'time@datetime',
        },
      };

      sourceRepo.findOne.mockResolvedValueOnce(scrapeSource);
      assertUrlAllowedMock.mockResolvedValue(new URL('https://blog.example'));

      const card = {
        $: jest.fn(async (sel: string) => {
          if (sel === 'h2') return { innerText: async () => 'Card Title' };
          if (sel === 'h2 a')
            return {
              getAttribute: async (a: string) =>
                a === 'href' ? '/posts/1' : null,
            };
          if (sel === 'p.excerpt')
            return { innerText: async () => 'Card summary' };
          if (sel === 'img')
            return {
              getAttribute: async (a: string) =>
                a === 'data-src' ? '/img/1.jpg' : null,
            };
          if (sel === 'time')
            return {
              getAttribute: async (a: string) =>
                a === 'datetime' ? '2026-01-15T10:00:00Z' : null,
            };
          return null;
        }),
      };

      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        waitForSelector: jest.fn().mockResolvedValue(undefined),
        $$: jest.fn().mockResolvedValue([card]),
      };
      const context = {
        newPage: jest.fn().mockResolvedValue(page),
        setDefaultTimeout: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      };
      launchMock.mockResolvedValue({
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue(context),
        close: jest.fn().mockResolvedValue(undefined),
      });

      const res = await processor.process(
        job({ sourceId: 'scr-1', url: 'https://blog.example' }),
      );

      expect(res).toEqual({ newArticles: 1 });
      const saved = articleRepo.save.mock.calls[0][0] as Article;
      expect(saved.title).toBe('Card Title');
      expect(saved.url).toBe('https://blog.example/posts/1');
      expect(saved.imageUrl).toBe('https://blog.example/img/1.jpg');
      expect(saved.publishedAt.toISOString()).toBe('2026-01-15T10:00:00.000Z');
    });

    it.each([
      ['card', { item: '.card', title: 'h2', url: 'a@href' }],
      ['page', { title: 'h2', url: 'a@href' }],
    ])('skips a %s whose link is too long', async (_name, selectors) => {
      sourceRepo.findOne.mockResolvedValueOnce({
        ...rssSource,
        id: 'scr-long',
        type: SourceType.SCRAPE,
        selectors,
      });
      assertUrlAllowedMock.mockResolvedValue(new URL('https://blog.example'));
      const find = (sel: string) =>
        Promise.resolve(
          {
            h2: { innerText: jest.fn().mockResolvedValue('Title') },
            a: {
              getAttribute: jest
                .fn()
                .mockResolvedValue(`/p?${'q'.repeat(5_000)}`),
            },
          }[sel] ?? null,
        );
      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        waitForSelector: jest.fn().mockResolvedValue(undefined),
        title: jest.fn().mockResolvedValue('Title'),
        $: find,
        $$: jest.fn().mockResolvedValue([{ $: find }]),
      };
      launchMock.mockResolvedValue({
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue({
          newPage: jest.fn().mockResolvedValue(page),
          setDefaultTimeout: () => undefined,
          close: jest.fn().mockResolvedValue(undefined),
        }),
        close: jest.fn().mockResolvedValue(undefined),
      });

      await processor.process(
        job({ sourceId: 'scr-long', url: 'https://blog.example' }),
      );
      expect(articleRepo.save).not.toHaveBeenCalled();
    });

    it('extracts @attr and url/imageUrl aliases in runSingleItem', async () => {
      const singleSource = {
        ...rssSource,
        id: 'scr-single',
        type: SourceType.SCRAPE,
        selectors: {
          title: 'h1',
          url: 'link[rel="canonical"]@href',
          imageUrl: 'meta[property="og:image"]@content',
        },
      };

      sourceRepo.findOne.mockResolvedValueOnce(singleSource);
      assertUrlAllowedMock.mockResolvedValue(new URL('https://news.example'));

      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        title: jest.fn().mockResolvedValue('Fallback Title'),
        $: jest.fn(async (sel: string) => {
          if (sel === 'h1') return { innerText: async () => 'Single Heading' };
          if (sel === 'link[rel="canonical"]')
            return {
              getAttribute: async () => 'https://news.example/canonical',
            };
          if (sel === 'meta[property="og:image"]')
            return {
              getAttribute: async () => 'https://news.example/hero.png',
            };
          return null;
        }),
      };
      const context = {
        newPage: jest.fn().mockResolvedValue(page),
        setDefaultTimeout: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      };
      launchMock.mockResolvedValue({
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue(context),
        close: jest.fn().mockResolvedValue(undefined),
      });

      const res = await processor.process(
        job({ sourceId: 'scr-single', url: 'https://news.example' }),
      );

      expect(res).toEqual({ newArticles: 1 });
      const saved = articleRepo.save.mock.calls[0][0] as Article;
      expect(saved.title).toBe('Single Heading');
      expect(saved.url).toBe('https://news.example/canonical');
      expect(saved.imageUrl).toBe('https://news.example/hero.png');
    });
  });

  describe('DIGEST vs NOTICE delivery modes', () => {
    it('DIGEST groups up to 300 new items into ONE digest Article and dedupes against prior digests', async () => {
      const digestSource = {
        ...rssSource,
        id: 'dig-1',
        name: 'Tech Digest',
        deliveryMode: 'DIGEST',
      } as unknown as Source;
      sourceRepo.findOne.mockResolvedValueOnce(digestSource);

      const items = Array.from({ length: 120 }, (_, i) => ({
        title: `Post ${i}`,
        link: `https://feed.example/post-${i}`,
      }));
      parseStringMock.mockResolvedValueOnce({ items });

      // Existing individual articles: empty; previous digest already saw post-0 and post-1
      articleRepo.find.mockResolvedValueOnce([]).mockResolvedValueOnce([
        {
          kind: 'DIGEST',
          batchItems: [
            { title: 'Post 0', url: 'https://feed.example/post-0' },
            { title: 'Post 1', url: 'https://feed.example/post-1' },
          ],
        },
      ]);

      const res = await processor.process(
        job({ sourceId: 'dig-1', url: rssSource.url }),
      );

      expect(res).toEqual({ newArticles: 1 });
      expect(articleRepo.save).toHaveBeenCalledTimes(1);
      const saved = articleRepo.save.mock.calls[0][0];
      expect(saved.kind).toBe('DIGEST');
      expect(saved.title).toBe('Tech Digest · 118 new items');
      expect(saved.batchItems).toHaveLength(118);
      expect(intelligenceQueue.add).not.toHaveBeenCalled();
    });

    it('NOTICE hashes raw content without parsing/storing/grouping items and fires 1 Notification', async () => {
      const noticeSource = {
        ...rssSource,
        id: 'not-1',
        name: 'Changelog',
        deliveryMode: 'NOTICE',
        lastSnapshotHash: null,
      } as unknown as Source;
      sourceRepo.findOne.mockResolvedValueOnce(noticeSource);
      subRepo.find.mockResolvedValueOnce([
        { id: 'sub-1', user: { id: 'u1' }, tags: ['ops'] },
      ]);
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss>v1 content</rss>'),
      );

      const res1 = await processor.process(
        job({ sourceId: 'not-1', url: rssSource.url }),
      );

      expect(parseStringMock).not.toHaveBeenCalled();
      expect(res1).toEqual({ newArticles: 1 });
      expect(articleRepo.save).toHaveBeenCalledTimes(1);
      const savedNotice = articleRepo.save.mock.calls[0][0];
      expect(savedNotice.kind).toBe('NOTICE');
      expect(savedNotice.title).toBe('New updates detected on Changelog');
      expect(savedNotice.url).toBe(rssSource.url);
      expect(savedNotice.content).toBe(
        'Page content changed since last check. Individual items were not scraped or grouped.',
      );
      expect(savedNotice.batchItems).toBeUndefined();
      expect(sourceRepo.update).toHaveBeenCalledWith(
        'not-1',
        expect.objectContaining({
          lastSnapshotHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        }),
      );
      expect(alertsService.createNotification).toHaveBeenCalledTimes(1);
      expect(alertsService.createNotification).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ kind: 'NOTICE' }),
      );
      expect(intelligenceQueue.add).not.toHaveBeenCalled();

      // Second run with same content -> unchanged hash, 0 saves
      articleRepo.save.mockClear();
      alertsService.createNotification.mockClear();
      sourceRepo.findOne.mockResolvedValueOnce(noticeSource);
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss>v1 content</rss>'),
      );

      const res2 = await processor.process(
        job({ sourceId: 'not-1', url: rssSource.url }),
      );
      expect(res2).toEqual({ newArticles: 0 });
      expect(articleRepo.save).not.toHaveBeenCalled();
      expect(alertsService.createNotification).not.toHaveBeenCalled();
    });

    it('NOTICE on SCRAPE source hashes selector text without parsing individual items', async () => {
      const scrapeNotice = {
        ...rssSource,
        id: 'scr-not-1',
        name: 'Portal',
        type: SourceType.SCRAPE,
        deliveryMode: 'NOTICE',
        lastSnapshotHash: null,
        selectors: { item: '.row', title: 'h2', link: 'a@href' },
      } as unknown as Source;

      sourceRepo.findOne.mockResolvedValueOnce(scrapeNotice);
      assertUrlAllowedMock.mockResolvedValue(new URL('https://portal.example'));

      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        $$: jest
          .fn()
          .mockResolvedValue([
            { innerText: async () => 'Notice item 1' },
            { innerText: async () => 'Notice item 2' },
          ]),
      };
      const context = {
        newPage: jest.fn().mockResolvedValue(page),
        setDefaultTimeout: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      };
      launchMock.mockResolvedValue({
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue(context),
        close: jest.fn().mockResolvedValue(undefined),
      });

      const res = await processor.process(
        job({ sourceId: 'scr-not-1', url: 'https://portal.example' }),
      );

      expect(res).toEqual({ newArticles: 1 });
      expect(articleRepo.save).toHaveBeenCalledTimes(1);
      expect(articleRepo.save.mock.calls[0][0].kind).toBe('NOTICE');
    });
  });

  describe('post-save intelligence queue, alert rules & custom feed notifications', () => {
    it('queues intelligence process-article, evaluates AlertRules, and respects CustomFeed notifyMode', async () => {
      parseStringMock.mockResolvedValueOnce({
        items: [{ title: 'Release v2', link: 'https://feed.example/v2' }],
      });
      subRepo.find.mockResolvedValue([
        { id: 'sub-1', user: { id: 'u1' }, tags: ['dev'], isPaused: false },
        { id: 'sub-2', user: { id: 'u2' }, tags: ['dev'], isPaused: true },
      ]);
      customFeedQb.getMany.mockResolvedValue([
        {
          id: 'cf-1',
          user: { id: 'u1' },
          subscriptionIds: ['sub-1'],
          tags: [],
          matchMode: 'ANY',
          notifyEnabled: true,
          notifyMode: 'INSTANT',
        },
      ]);

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(intelligenceQueue.add).toHaveBeenCalledWith('process-article', {
        articleId: 'a-1',
        sourceId: 'src-1',
      });
      expect(alertsService.evaluateForArticle).toHaveBeenCalledTimes(1);
      expect(alertsService.evaluateForArticle).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ id: 'a-1', title: 'Release v2' }),
        expect.objectContaining({
          sourceId: 'src-1',
          customFeedIds: ['cf-1'],
        }),
      );
      expect(alertsService.createNotification).toHaveBeenCalledTimes(1);
      expect(alertsService.createNotification).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ kind: 'FEED', title: 'Release v2' }),
      );
    });

    it('raises no alert for an article that the filter of the subscriber hides', async () => {
      const sub = { user: { id: 'u1' }, filterKeywords: ['angular'] };

      await (processor as any).evaluateAlertsAndNotifications(
        [
          { id: 'a1', title: 'Angular 22', content: '' },
          { id: 'a2', title: 'React 20', content: '' },
        ],
        rssSource,
        [sub],
      );

      expect(
        alertsService.evaluateForArticle.mock.calls.map((c: any) => c[1].id),
      ).toEqual(['a1']);
    });

    it('suppresses FEED notifications when matching CustomFeed uses ALERTS_ONLY', async () => {
      parseStringMock.mockResolvedValueOnce({
        items: [{ title: 'Quiet Item', link: 'https://feed.example/q' }],
      });
      subRepo.find.mockResolvedValue([
        { id: 'sub-1', user: { id: 'u1' }, tags: ['dev'], isPaused: false },
      ]);
      customFeedQb.getMany.mockResolvedValue([
        {
          id: 'cf-1',
          user: { id: 'u1' },
          subscriptionIds: ['sub-1'],
          tags: [],
          matchMode: 'ANY',
          notifyEnabled: true,
          notifyMode: 'ALERTS_ONLY',
        },
      ]);

      await processor.process(job({ sourceId: 'src-1', url: rssSource.url }));

      expect(alertsService.evaluateForArticle).toHaveBeenCalledTimes(1);
      expect(alertsService.createNotification).not.toHaveBeenCalled();
    });
  });

  describe('issue #32: conditional GET', () => {
    const LAST_MODIFIED = 'Wed, 21 Oct 2026 07:28:00 GMT';
    const notModified = () => ({
      ok: false,
      status: 304,
      url: rssSource.url,
      headers: new Headers(),
    });

    // The database row: a run only sees what earlier runs really persisted.
    let row: Source;

    beforeEach(() => {
      row = { ...rssSource, deliveryMode: 'INDIVIDUAL' } as Source;
      sourceRepo.findOne.mockImplementation(() => Promise.resolve({ ...row }));
      sourceRepo.update.mockImplementation(
        (criteria: string | Partial<Source>, values: Partial<Source>) => {
          const matches =
            typeof criteria === 'string' ||
            Object.entries(criteria).every(
              ([key, value]) => row[key as keyof Source] === value,
            );
          if (matches) Object.assign(row, values);
          return Promise.resolve({ affected: matches ? 1 : 0 });
        },
      );
    });

    const fetchFeed = () =>
      processor.process(job({ sourceId: 'src-1', url: rssSource.url }));
    const sentHeaders = (call: number): Record<string, string> =>
      safeFetchMock.mock.calls[call][1].headers;

    it.each(['INDIVIDUAL', 'DIGEST', 'NOTICE'])(
      'treats a 304 as a miss without parsing the feed (%s)',
      async (deliveryMode) => {
        Object.assign(row, { deliveryMode, etag: '"v1"' });
        safeFetchMock.mockResolvedValueOnce(notModified());

        await expect(fetchFeed()).resolves.toEqual({ newArticles: 0 });

        expect(parseStringMock).not.toHaveBeenCalled();
        expect(articleRepo.save).not.toHaveBeenCalled();
        expect(row.consecutiveMisses).toBe(1);
        expect(row.nextFetchAt.getTime()).toBeGreaterThan(Date.now());
        expect(row.etag).toBe('"v1"');
      },
    );

    it('reports a 304 that answers an unconditional request as a failure', async () => {
      safeFetchMock.mockResolvedValueOnce(notModified());

      await expect(fetchFeed()).rejects.toThrow('responded 304');

      expect(row.lastError).toContain('responded 304');
    });

    it('reports a 304 of a redirect target as a failure', async () => {
      row.etag = '"v1"';
      safeFetchMock.mockResolvedValueOnce({
        ...notModified(),
        url: 'https://elsewhere.example/rss',
      });

      await expect(fetchFeed()).rejects.toThrow('responded 304');

      expect(row.lastError).toContain('responded 304');
    });

    it('stores the validators of a source URL with a fragment', async () => {
      row.url = `${rssSource.url}#news`;
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss/>', { etag: '"v1"' }),
      );

      await processor.process(job({ sourceId: 'src-1', url: row.url }));

      expect(row.etag).toBe('"v1"');
    });

    it('clears an earlier error on a 304', async () => {
      Object.assign(row, {
        etag: '"v1"',
        lastError: 'boom',
        lastErrorAt: new Date(),
      });
      safeFetchMock.mockResolvedValueOnce(notModified());

      await fetchFeed();

      expect(row.lastError).toBeNull();
      expect(row.lastErrorAt).toBeNull();
    });

    it('stores the validators of a 200 and sends them back unchanged', async () => {
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss/>', {
          etag: 'W/"v1"',
          'last-modified': LAST_MODIFIED,
        }),
      );

      await fetchFeed();
      await fetchFeed();

      expect(sentHeaders(0)).not.toHaveProperty('If-None-Match');
      expect(sentHeaders(0)).not.toHaveProperty('If-Modified-Since');
      expect(sentHeaders(1)).toMatchObject({
        'If-None-Match': 'W/"v1"',
        'If-Modified-Since': LAST_MODIFIED,
      });
    });

    it('forgets the validators when a 200 no longer carries them', async () => {
      Object.assign(row, { etag: '"v1"', lastModified: LAST_MODIFIED });

      await fetchFeed();

      expect(row.etag).toBeNull();
      expect(row.lastModified).toBeNull();
    });

    it('drops a validator that does not fit its column and keeps the other', async () => {
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss/>', {
          etag: `"${'x'.repeat(254)}"`,
          'last-modified': LAST_MODIFIED,
        }),
      );

      await fetchFeed();

      expect(row.etag).toBeNull();
      expect(row.lastModified).toBe(LAST_MODIFIED);
      expect(row.lastError).toBeNull();
    });

    it('does not store the validators of a redirect target', async () => {
      safeFetchMock.mockResolvedValueOnce({
        ...feedResponse('<rss/>', { etag: '"other"' }),
        url: 'https://elsewhere.example/rss',
      });

      await fetchFeed();

      expect(row.etag).toBeNull();
    });

    it('does not store the validators of a URL the source had when the job was queued', async () => {
      row.url = 'https://feed.example/new';
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss/>', { etag: '"old"' }),
      );

      await fetchFeed();

      expect(row.etag).toBeNull();
    });

    it('fetches in full again when an item could not be saved', async () => {
      row.etag = '"v1"';
      parseStringMock.mockResolvedValue({
        items: [
          { title: 'A', link: 'https://feed.example/a' },
          { title: 'B', link: 'https://feed.example/b' },
        ],
      });
      articleRepo.save.mockRejectedValueOnce(new Error('Lock wait timeout'));
      safeFetchMock.mockImplementation((url: string) =>
        Promise.resolve(
          url === rssSource.url
            ? feedResponse('<rss/>', { etag: '"v2"' })
            : { ok: false, status: 404 },
        ),
      );

      await fetchFeed();
      expect(row.etag).toBeNull();

      safeFetchMock.mockClear();
      await fetchFeed();
      expect(sentHeaders(0)).not.toHaveProperty('If-None-Match');
      expect(row.etag).toBe('"v2"');
    });

    it('keeps the validators when the save only hit an existing article', async () => {
      parseStringMock.mockResolvedValue({
        items: [{ title: 'A', link: 'https://feed.example/a' }],
      });
      articleRepo.save.mockRejectedValueOnce({ code: 'ER_DUP_ENTRY' });
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss/>', { etag: '"v1"' }),
      );

      await fetchFeed();

      expect(row.etag).toBe('"v1"');
    });

    it.each([
      ['parsing', () => parseStringMock.mockRejectedValueOnce(new Error('x'))],
      [
        'a post-save hook',
        () => {
          parseStringMock.mockResolvedValueOnce({
            items: [{ title: 'A', link: 'https://feed.example/a' }],
          });
          subRepo.find.mockRejectedValueOnce(new Error('x'));
        },
      ],
    ])('does not store the validators when %s fails', async (_name, fail) => {
      fail();
      safeFetchMock.mockResolvedValueOnce(
        feedResponse('<rss/>', { etag: '"v1"' }),
      );

      await expect(fetchFeed()).rejects.toThrow('x');

      expect(row.etag).toBeNull();
    });

    it('does not store the validators when the job times out', async () => {
      jest.useFakeTimers();
      try {
        parseStringMock.mockResolvedValueOnce({
          items: [{ title: 'A', link: 'https://feed.example/a' }],
        });
        articleRepo.save.mockImplementationOnce(() => new Promise(() => {}));
        safeFetchMock.mockResolvedValueOnce(
          feedResponse('<rss/>', { etag: '"v1"' }),
        );

        const promise = fetchFeed();
        promise.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(95_000);

        await expect(promise).rejects.toThrow(/timed out/);
        expect(row.etag).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it.each([
      { url: 'https://feed.example/other' },
      { deliveryMode: 'NOTICE' },
    ])(
      'does not store the validators when the source was edited meanwhile: %j',
      async (edit) => {
        parseStringMock.mockImplementationOnce(() => {
          Object.assign(row, edit);
          return Promise.resolve({ items: [] });
        });
        safeFetchMock.mockResolvedValueOnce(
          feedResponse('<rss/>', { etag: '"v1"' }),
        );

        await fetchFeed();

        expect(row.etag).toBeNull();
      },
    );
  });
});
