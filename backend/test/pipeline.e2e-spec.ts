import { randomBytes } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { DataSource, QueryRunner } from 'typeorm';
import { AdminService } from '../src/admin/admin.service';
import { Article } from '../src/feeds/entities/article.entity';
import { Source } from '../src/feeds/entities/source.entity';
import { Subscription } from '../src/feeds/entities/subscription.entity';
import { UserArticleState } from '../src/feeds/entities/user-article-state.entity';
import { CustomFeed } from '../src/feeds/entities/custom-feed.entity';
import { Notification } from '../src/feeds/entities/notification.entity';
import { FeedsScheduler } from '../src/feeds/feeds.scheduler';
import { FeedsService } from '../src/feeds/feeds.service';
import { AddArticleFullTextIndex1798300400000 } from '../src/migrations/1798300400000-AddArticleFullTextIndex';
import { ScraperProcessor } from '../src/scraper/scraper.processor';
import { WebhookDelivery } from '../src/webhooks/entities/webhook-delivery.entity';
import { Webhook } from '../src/webhooks/entities/webhook.entity';
import { WebhooksProcessor } from '../src/webhooks/webhooks.processor';
import { WebhooksService } from '../src/webhooks/webhooks.service';

// Runs against a real MySQL because the defects it guards (TypeORM query
// building, MySQL DDL rules) never show up with mocked repositories.
// Needs DB_HOST/DB_PORT/DB_USER/DB_PASSWORD of a user allowed to CREATE DATABASE;
// it works in a throwaway database and drops it afterwards.
jest.setTimeout(60_000);

const dbName = `feeder_e2e_${randomBytes(4).toString('hex')}`;
const connection = {
  type: 'mysql' as const,
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 3306),
  username: process.env.DB_USER ?? 'root',
  password: process.env.DB_PASSWORD ?? 'rootpassword',
  timezone: 'Z',
};

describe('Ingestion pipeline against MySQL (e2e)', () => {
  let admin: DataSource;
  let ds: DataSource;

  beforeAll(async () => {
    admin = await new DataSource(connection).initialize();
    await admin.query(`CREATE DATABASE \`${dbName}\``);
    ds = await new DataSource({
      ...connection,
      database: dbName,
      entities: [join(__dirname, '../src/**/*.entity.ts')],
      migrations: [join(__dirname, '../src/migrations/*.ts')],
      synchronize: false,
    }).initialize();
  });

  afterAll(async () => {
    await ds?.destroy();
    await admin?.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await admin?.destroy();
  });

  it('production migrations apply to an empty database and match the entities', async () => {
    await ds.runMigrations();

    const pending = await ds.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map((q) => q.query)).toEqual([]);

    const subscriptionIndex: { Non_unique: number }[] = await ds.query(
      "SHOW INDEX FROM `subscription` WHERE Key_name = 'IDX_40e9f10fab4aba3b1baedd2441'",
    );
    expect(subscriptionIndex.map((row) => Number(row.Non_unique))).toEqual([
      0, 0,
    ]);
  });

  describe('with data', () => {
    const userId = '00000000-0000-4000-8000-000000000001';

    beforeAll(async () => {
      await ds.query('INSERT INTO `user` (id, email) VALUES (?, ?)', [
        userId,
        'e2e@example.com',
      ]);
    });

    afterEach(async () => {
      await ds.query('DELETE FROM `article`');
      await ds.query('DELETE FROM `subscription`');
      await ds.query('DELETE FROM `source`');
    });

    const addSubscribedSource = async (
      id: string,
      url: string,
      nextFetchAt: string | null,
    ) => {
      await ds.query(
        'INSERT INTO `source` (id, url, name, nextFetchAt) VALUES (?, ?, ?, ?)',
        [id, url, id, nextFetchAt],
      );
      await ds.query(
        'INSERT INTO `subscription` (id, userId, sourceId) VALUES (UUID(), ?, ?)',
        [userId, id],
      );
    };

    it('scheduler enqueues due sources with a subscriber, never-fetched first, then the most overdue', async () => {
      await ds.query(
        'INSERT INTO `source` (id, url, name, nextFetchAt) VALUES (?, ?, ?, ?)',
        ['src-orphan', 'https://o.example', 'src-orphan', '2019-01-01'],
      );
      await addSubscribedSource(
        'src-recent',
        'https://a.example',
        '2024-06-01',
      );
      await addSubscribedSource('src-never', 'https://b.example', null);
      await addSubscribedSource(
        'src-oldest',
        'https://c.example',
        '2020-01-01',
      );
      await addSubscribedSource(
        'src-future',
        'https://d.example',
        '2999-01-01',
      );

      const enqueued: string[] = [];
      const queue = {
        getJob: async () => undefined,
        add: async (_name: string, data: { sourceId: string }) => {
          enqueued.push(data.sourceId);
        },
      };
      const scheduler = new FeedsScheduler(
        ds.getRepository(Source),
        queue as unknown as Queue,
      );

      await scheduler.scheduleFeeds();

      expect(enqueued).toEqual(['src-never', 'src-oldest', 'src-recent']);
    });

    it('an edited source does not keep the validators a job in flight stored for its old URL', async () => {
      const oldUrl = 'https://a.example/old';
      await addSubscribedSource('src-own', oldUrl, null);
      await ds.query('UPDATE `source` SET isPrivate = 1');
      const [{ id: subscriptionId }]: { id: string }[] = await ds.query(
        'SELECT id FROM `subscription`',
      );
      // The job commits between the SELECT and the UPDATE of save().
      const jobInFlight = {
        listenTo: () => Source,
        beforeUpdate: async () => {
          await ds.query(
            'UPDATE `source` SET etag = ? WHERE id = ? AND url = ?',
            ['"old"', 'src-own', oldUrl],
          );
        },
      };
      ds.subscribers.push(jobInFlight);
      const unused = undefined as never;
      const service = new FeedsService(
        ds.getRepository(Source),
        ds.getRepository(Subscription),
        unused,
        unused,
        unused,
        unused,
        unused,
      );

      try {
        await service.updateSubscription(userId, subscriptionId, {
          url: 'https://b.example/new',
        });
      } finally {
        ds.subscribers.splice(ds.subscribers.indexOf(jobInFlight), 1);
      }

      await expect(
        ds.getRepository(Source).findOneByOrFail({ id: 'src-own' }),
      ).resolves.toMatchObject({
        url: 'https://b.example/new',
        etag: null,
        lastModified: null,
      });
    });

    describe('article search', () => {
      const fullTextIndex = 'IDX_98e9a5dcb3b0250fcf2b85e950';
      let service: FeedsService;

      beforeAll(() => {
        service = new FeedsService(
          ds.getRepository(Source),
          ds.getRepository(Subscription),
          ds.getRepository(Article),
          ds.getRepository(UserArticleState),
          ds.getRepository(CustomFeed),
          ds.getRepository(Notification),
          {} as Queue,
        );
      });

      beforeEach(() => addSubscribedSource('src-a', 'https://a.example', null));

      const addArticles = (
        articles: {
          id: string;
          title: string;
          publishedAt: string;
          content?: string;
          sourceId?: string;
          clusterId?: string;
        }[],
      ) =>
        ds.query(
          'INSERT INTO `article` (id, title, content, url, publishedAt, sourceId, clusterId) VALUES ?',
          [
            articles.map((a) => [
              a.id,
              a.title,
              a.content ?? null,
              `https://a.example/${a.id}`,
              a.publishedAt,
              a.sourceId ?? 'src-a',
              a.clusterId ?? null,
            ]),
          ],
        );

      const searchIds = async (
        query: Parameters<FeedsService['getArticles']>[1],
      ) => (await service.getArticles(userId, query)).data.map((a) => a.id);

      const strongOldAndWeakNew = [
        {
          id: 'strong-old',
          title: 'Kubernetes scaling',
          content: 'kubernetes kubernetes kubernetes',
          publishedAt: '2020-01-01',
        },
        {
          id: 'weak-new',
          title: 'Weekly notes',
          content: 'one line on kubernetes',
          publishedAt: '2026-01-01',
        },
        { id: 'other', title: 'Gardening', publishedAt: '2026-01-02' },
      ];

      it.each([{}, { clustered: true }, { view: 'for_you' as const }])(
        'puts the better match before the newer one with %j',
        async (query) => {
          await addArticles(strongOldAndWeakNew);

          await expect(
            searchIds({ search: 'kubernetes', ...query }),
          ).resolves.toEqual(['strong-old', 'weak-new']);
        },
      );

      it('never returns an article of a source the user does not follow', async () => {
        await ds.query(
          'INSERT INTO `source` (id, url, name) VALUES (?, ?, ?)',
          ['src-foreign', 'https://f.example', 'src-foreign'],
        );
        await addArticles([
          ...strongOldAndWeakNew,
          {
            id: 'foreign',
            title: 'Kubernetes kubernetes kubernetes',
            publishedAt: '2026-01-03',
            sourceId: 'src-foreign',
          },
        ]);

        await expect(searchIds({ search: 'kubernetes' })).resolves.toEqual([
          'strong-old',
          'weak-new',
        ]);
      });

      it('combines with the unread, saved and tag filters', async () => {
        await addArticles(strongOldAndWeakNew);
        await service.setArticleRead(userId, 'strong-old', true);
        await service.setArticleSaved(userId, 'strong-old', true);
        await ds.query('UPDATE `subscription` SET tags = ?', ['infra']);
        const search = 'kubernetes';

        await expect(searchIds({ search, view: 'unread' })).resolves.toEqual([
          'weak-new',
        ]);
        await expect(searchIds({ search, view: 'saved' })).resolves.toEqual([
          'strong-old',
        ]);
        await expect(searchIds({ search, tag: 'infra' })).resolves.toHaveLength(
          2,
        );
        await expect(searchIds({ search, tag: 'nope' })).resolves.toEqual([]);
      });

      it('pages through equally relevant articles without duplicates or gaps', async () => {
        const tied = Array.from({ length: 45 }, (_, i) => ({
          id: `tied-${String(i).padStart(2, '0')}`,
          title: 'Kubernetes release',
          publishedAt: '2026-01-01',
        }));
        await addArticles([...tied].reverse());

        const pages = await Promise.all(
          [1, 2, 3, 4, 5].map((page) =>
            service.getArticles(userId, {
              search: 'kubernetes',
              page,
              limit: 10,
            }),
          ),
        );

        expect(pages.map((p) => p.total)).toEqual([45, 45, 45, 45, 45]);
        expect(pages.flatMap((p) => p.data.map((a) => a.id))).toEqual(
          tied.map((a) => a.id),
        );
      });

      it('lets relevance pick the candidates of the grouped view', async () => {
        await addArticles([
          ...Array.from({ length: 510 }, (_, i) => ({
            id: `weak-${i}`,
            title: 'Weekly notes',
            content: 'one line on kubernetes',
            publishedAt: '2026-01-01',
          })),
          strongOldAndWeakNew[0],
        ]);

        const [first] = await searchIds({
          search: 'kubernetes',
          clustered: true,
        });
        expect(first).toBe('strong-old');
      });

      it('finds text InnoDB cannot split into words', async () => {
        await addArticles([
          {
            id: 'cjk',
            title: '東京で地震が発生しました',
            publishedAt: '2026-01-01',
          },
          {
            id: 'cpp',
            title: 'What is new in C++',
            publishedAt: '2026-01-01',
          },
        ]);

        await expect(searchIds({ search: '地震' })).resolves.toEqual(['cjk']);
        await expect(searchIds({ search: 'c++' })).resolves.toEqual(['cpp']);
      });

      it('sends paging and count queries that read the FULLTEXT index', async () => {
        await addArticles(strongOldAndWeakNew);
        const logQuery = jest.spyOn(ds.logger, 'logQuery');
        // TypeORM skips the count when the first page is not full.
        await searchIds({ search: 'kubernetes', limit: 1 });
        const sent = logQuery.mock.calls.filter(
          ([sql]) =>
            sql.includes('MATCH') && !sql.includes('`article`.`id` IN'),
        );
        logQuery.mockRestore();

        expect(sent).toHaveLength(2);
        for (const [sql, params] of sent) {
          const plan: { table: string; key: string }[] = await ds.query(
            `EXPLAIN ${sql}`,
            params,
          );
          expect(plan.find((row) => row.table === 'article')?.key).toBe(
            fullTextIndex,
          );
        }
      });

      it('the index migration reverts and reapplies on a table with articles', async () => {
        await addArticles(strongOldAndWeakNew);
        const migration = new AddArticleFullTextIndex1798300400000();
        const runner = ds.createQueryRunner();
        const indexRows = () =>
          ds.query('SHOW INDEX FROM `article` WHERE Key_name = ?', [
            fullTextIndex,
          ]);

        try {
          await migration.down(runner);
          await expect(indexRows()).resolves.toHaveLength(0);
          await migration.up(runner);
          // Relevance uses the persisted row count, which MySQL refreshes in
          // the background: rows inserted a moment ago are not in it yet.
          await runner.query('ANALYZE TABLE `article`');
        } finally {
          await runner.release();
        }

        await expect(indexRows()).resolves.toHaveLength(2);
        await expect(searchIds({ search: 'kubernetes' })).resolves.toEqual([
          'strong-old',
          'weak-new',
        ]);
      });
    });

    it('the full-text migration accepts the index a killed boot left behind, and no other failure', async () => {
      const migration = new AddArticleFullTextIndex1798300400000();
      const runner = ds.createQueryRunner();
      try {
        await expect(migration.up(runner)).resolves.toBeUndefined();
      } finally {
        await runner.release();
      }

      const failure = Object.assign(new Error('disk full'), {
        code: 'ER_RECORD_FILE_FULL',
      });
      await expect(
        migration.up({
          query: () => Promise.reject(failure),
        } as unknown as QueryRunner),
      ).rejects.toBe(failure);
    });

    describe('RSS ingestion', () => {
      let server: Server;
      let feedUrl: string;
      let etag: string | undefined;
      let extraItem: string;
      const statuses: number[] = [];

      beforeAll(async () => {
        server = createServer((req, res) => {
          const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
          if (req.url !== '/feed') {
            res.statusCode = 404;
            res.end();
            return;
          }
          if (etag) res.setHeader('etag', etag);
          // Like Express, which never answers 304 to a no-cache request.
          const reload = req.headers['cache-control'] === 'no-cache';
          res.statusCode =
            etag && !reload && req.headers['if-none-match'] === etag
              ? 304
              : 200;
          statuses.push(res.statusCode);
          if (res.statusCode === 304) {
            res.end();
            return;
          }
          res.setHeader('content-type', 'application/rss+xml');
          res.end(
            `<?xml version="1.0"?><rss version="2.0"><channel><title>e2e</title>
						<item><title>One</title><link>${base}/one</link></item>
						<item><title>Two</title><link>${base}/two</link></item>
						${extraItem}</channel></rss>`,
          );
        });
        await new Promise<void>((resolve) =>
          server.listen(0, '127.0.0.1', resolve),
        );
        feedUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed`;
      });

      beforeEach(() => {
        etag = undefined;
        extraItem = '';
        statuses.length = 0;
      });

      afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
      });

      const createProcessor = () =>
        new ScraperProcessor(
          ds.getRepository(Article),
          ds.getRepository(Source),
          ds.getRepository(Subscription),
          ds.getRepository(Webhook),
          { add: async () => undefined } as unknown as Queue,
          {
            get: (key: string) =>
              key === 'SSRF_ALLOWED_HOSTS' ? '127.0.0.1' : undefined,
          } as unknown as ConfigService,
        );
      const job = (id: string) =>
        ({
          id,
          data: { sourceId: 'src-rss', url: feedUrl },
          attemptsMade: 0,
          opts: { attempts: 1 },
        }) as never;

      it('a second fetch of the same feed succeeds and stores nothing new', async () => {
        await addSubscribedSource('src-rss', feedUrl, null);
        const processor = createProcessor();

        await expect(processor.process(job('first'))).resolves.toEqual({
          newArticles: 2,
        });
        await expect(processor.process(job('second'))).resolves.toEqual({
          newArticles: 0,
        });
        await expect(ds.getRepository(Article).count()).resolves.toBe(2);
      });

      it('an unchanged feed answers 304 and a changed one still brings the new article', async () => {
        await addSubscribedSource('src-rss', feedUrl, null);
        const processor = createProcessor();
        etag = 'W/"v1"';

        await processor.process(job('first'));
        await expect(processor.process(job('unchanged'))).resolves.toEqual({
          newArticles: 0,
        });
        expect(statuses).toEqual([200, 304]);

        etag = 'W/"v2"';
        extraItem = `<item><title>Three</title><link>${feedUrl}/three</link></item>`;
        await expect(processor.process(job('changed'))).resolves.toEqual({
          newArticles: 1,
        });
        expect(statuses).toEqual([200, 304, 200]);
        await expect(
          ds.getRepository(Source).findOneByOrFail({ id: 'src-rss' }),
        ).resolves.toMatchObject({ etag: 'W/"v2"', consecutiveMisses: 0 });
      });
    });

    describe('admin failing sources', () => {
      const adminService = () =>
        new AdminService(
          ds,
          ds.getRepository(Source),
          ds.getRepository(Article),
          {} as Redis,
          {} as Queue,
          {} as Queue,
        );

      it('lists only failing sources, latest error first, with their subscriber count', async () => {
        await addSubscribedSource('src-old', 'https://old.example', null);
        await addSubscribedSource('src-ok', 'https://ok.example', null);
        await ds.query(
          'INSERT INTO `source` (id, url, name) VALUES (?, ?, ?)',
          ['src-new', 'https://new.example', 'src-new'],
        );
        await ds.query(
          "UPDATE `source` SET lastError = 'boom', lastErrorAt = ?, consecutiveMisses = 2 WHERE id = ?",
          ['2026-01-01 10:00:00', 'src-old'],
        );
        await ds.query(
          "UPDATE `source` SET lastError = 'bang', lastErrorAt = ? WHERE id = ?",
          ['2026-01-02 10:00:00', 'src-new'],
        );

        const failing = await adminService().getFailingSources();

        expect(failing.map((s) => [s.id, s.subscriberCount])).toEqual([
          ['src-new', 0],
          ['src-old', 1],
        ]);
        expect(failing[1]).toMatchObject({
          url: 'https://old.example',
          type: 'RSS',
          lastError: 'boom',
          lastErrorAt: new Date('2026-01-01T10:00:00Z'),
          consecutiveMisses: 2,
        });
      });

      it('withholds the details of a private source', async () => {
        const url = 'https://private.example/rss?token=s3cret';
        await ds.getRepository(Source).save({
          id: 'src-private',
          name: 'My bank',
          url,
          isPrivate: true,
          selectors: { script: 'private-script' },
          apiConfig: { headers: 'private-headers' },
          lastError: `Feed ${url} responded 401`,
          lastErrorAt: new Date('2026-01-01T10:00:00Z'),
        });

        const failing = await adminService().getFailingSources();

        expect(failing).toEqual([
          expect.objectContaining({
            id: 'src-private',
            isPrivate: true,
            name: null,
            url: null,
            lastError: null,
          }),
        ]);
        expect(JSON.stringify(failing)).not.toMatch(
          /s3cret|My bank|selectors|apiConfig|private-script|private-headers/,
        );
      });

      it('a source leaves the list once a fetch succeeds', async () => {
        let status = 500;
        const server = createServer((_req, res) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/rss+xml');
          res.end(
            '<?xml version="1.0"?><rss version="2.0"><channel><title>e2e</title></channel></rss>',
          );
        });
        await new Promise<void>((resolve) =>
          server.listen(0, '127.0.0.1', resolve),
        );
        try {
          const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed`;
          await addSubscribedSource('src-flaky', url, null);
          const processor = new ScraperProcessor(
            ds.getRepository(Article),
            ds.getRepository(Source),
            ds.getRepository(Subscription),
            ds.getRepository(Webhook),
            { add: async () => undefined } as unknown as Queue,
            {
              get: (key: string) =>
                key === 'SSRF_ALLOWED_HOSTS' ? '127.0.0.1' : undefined,
            } as unknown as ConfigService,
          );
          const job = {
            id: 'flaky',
            data: { sourceId: 'src-flaky', url },
            attemptsMade: 0,
            opts: { attempts: 1 },
          } as never;

          await expect(processor.process(job)).rejects.toThrow('500');
          const failing = await adminService().getFailingSources();
          expect(failing.map((s) => s.id)).toEqual(['src-flaky']);

          status = 200;
          await processor.process(job);
          await expect(adminService().getFailingSources()).resolves.toEqual([]);
        } finally {
          await new Promise((resolve) => server.close(resolve));
        }
      });
    });

    describe('webhook delivery log', () => {
      const webhookId = '00000000-0000-4000-8000-0000000000a1';
      const otherWebhookId = '00000000-0000-4000-8000-0000000000a2';
      let server: Server;
      let receiverUrl: string;
      let processor: WebhooksProcessor;
      let service: WebhooksService;

      beforeAll(async () => {
        server = createServer((req, res) => {
          res.statusCode = Number(req.url?.slice(1));
          res.end();
        });
        await new Promise<void>((resolve) =>
          server.listen(0, '127.0.0.1', resolve),
        );
        receiverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        processor = new WebhooksProcessor(
          { get: () => '127.0.0.1' } as unknown as ConfigService,
          ds.getRepository(WebhookDelivery),
          ds.getRepository(Webhook),
        );
        service = new WebhooksService(
          ds.getRepository(Webhook),
          ds.getRepository(WebhookDelivery),
          { add: async () => undefined } as unknown as Queue,
        );
        for (const id of [webhookId, otherWebhookId]) {
          await ds.query(
            'INSERT INTO `webhook` (id, url, userId) VALUES (?, ?, ?)',
            [id, receiverUrl, userId],
          );
        }
      });

      afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
      });

      const deliver = (id: string, status: number) =>
        processor.process({
          id: 'job',
          data: {
            webhookId: id,
            targetUrl: `${receiverUrl}/${status}`,
            secret: 'a-signing-secret-1234',
            payload: {},
          },
        } as never);

      it('keeps the newest 20 per webhook, also when deliveries finish at the same time', async () => {
        await deliver(otherWebhookId, 200);
        for (let i = 0; i < 5; i++) await deliver(webhookId, 200);

        await Promise.all(
          Array.from({ length: 30 }, () => deliver(webhookId, 201)),
        );
        await expect(deliver(webhookId, 500)).rejects.toThrow('500');

        const kept = await service.findDeliveries(userId, webhookId);
        expect(kept.map((d) => d.statusCode)).toEqual([
          500,
          ...Array.from({ length: 19 }, () => 201),
        ]);
        await expect(
          ds
            .getRepository(WebhookDelivery)
            .countBy({ webhook: { id: webhookId } }),
        ).resolves.toBe(20);
        await expect(
          service.findDeliveries(userId, otherWebhookId),
        ).resolves.toHaveLength(1);
      });

      it('goes away with its webhook', async () => {
        await service.remove(userId, webhookId);

        await expect(
          ds
            .getRepository(WebhookDelivery)
            .countBy({ webhook: { id: webhookId } }),
        ).resolves.toBe(0);
      });
    });
  });
});
