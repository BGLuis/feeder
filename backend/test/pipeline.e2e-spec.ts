import { randomBytes } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { DataSource, QueryRunner } from 'typeorm';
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
import { Webhook } from '../src/webhooks/entities/webhook.entity';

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

      beforeAll(async () => {
        server = createServer((_req, res) => {
          const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
          res.setHeader('content-type', 'application/rss+xml');
          res.end(
            `<?xml version="1.0"?><rss version="2.0"><channel><title>e2e</title>
						<item><title>One</title><link>${base}/one</link></item>
						<item><title>Two</title><link>${base}/two</link></item>
						</channel></rss>`,
          );
        });
        await new Promise<void>((resolve) =>
          server.listen(0, '127.0.0.1', resolve),
        );
        feedUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed`;
      });

      afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
      });

      it('a second fetch of the same feed succeeds and stores nothing new', async () => {
        await addSubscribedSource('src-rss', feedUrl, null);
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
        const job = (id: string) =>
          ({
            id,
            data: { sourceId: 'src-rss', url: feedUrl },
            attemptsMade: 0,
            opts: { attempts: 1 },
          }) as never;

        await expect(processor.process(job('first'))).resolves.toEqual({
          newArticles: 2,
        });
        await expect(processor.process(job('second'))).resolves.toEqual({
          newArticles: 0,
        });
        await expect(ds.getRepository(Article).count()).resolves.toBe(2);
      });
    });
  });
});
