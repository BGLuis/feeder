import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { IsolationLevel } from 'typeorm/driver/types/IsolationLevel';
import {
  ArticleRetentionService,
  KEEP_NEWEST_PER_SOURCE,
  RETENTION_BATCH_SIZE,
} from '../src/feeds/article-retention.service';
import { Article } from '../src/feeds/entities/article.entity';
import { CustomFeed } from '../src/feeds/entities/custom-feed.entity';
import { Notification } from '../src/feeds/entities/notification.entity';
import { Source } from '../src/feeds/entities/source.entity';
import { Subscription } from '../src/feeds/entities/subscription.entity';
import { UserArticleState } from '../src/feeds/entities/user-article-state.entity';
import { FeedsService } from '../src/feeds/feeds.service';
import { ScraperProcessor } from '../src/scraper/scraper.processor';
import { Webhook } from '../src/webhooks/entities/webhook.entity';

// Real MySQL: which rows a DELETE matches, the ranking and the row locks are
// the feature, and a mocked repository shows none of them.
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

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

describe('Article retention against MySQL (e2e)', () => {
  const userId = randomUUID();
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
    await ds.runMigrations();
    await ds.query('INSERT INTO `user` (id, email) VALUES (?, ?)', [
      userId,
      'e2e@example.com',
    ]);
  });

  afterEach(async () => {
    await ds.query('DELETE FROM `webhook`');
    await ds.query('DELETE FROM `source`');
  });

  afterAll(async () => {
    await ds?.destroy();
    await admin?.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await admin?.destroy();
  });

  const retention = (days = 90, dataSource = ds) =>
    new ArticleRetentionService(dataSource, {
      get: () => days,
    } as unknown as ConfigService);

  /** Runs `action` in the middle of the batch, right after `statement`. */
  const duringBatch = (statement: string, action: () => void) =>
    ({
      query: ds.query.bind(ds),
      transaction: (
        isolation: IsolationLevel,
        work: (manager: EntityManager) => Promise<number>,
      ) =>
        ds.transaction(isolation, (manager) =>
          work({
            query: async (sql: string, parameters: unknown[]) => {
              const result: unknown = await manager.query(sql, parameters);
              if (sql.includes(statement)) {
                action();
                await setTimeout(300);
              }
              return result;
            },
          } as EntityManager),
        ),
    }) as unknown as DataSource;

  const feedsService = () =>
    new FeedsService(
      ds.getRepository(Source),
      ds.getRepository(Subscription),
      ds.getRepository(Article),
      ds.getRepository(UserArticleState),
      ds.getRepository(CustomFeed),
      ds.getRepository(Notification),
      {} as Queue,
    );

  const addSource = async (columns: Partial<Source> = {}) => {
    const id = randomUUID();
    await ds.getRepository(Source).insert({
      id,
      url: `https://${id}.example/feed`,
      name: id,
      ...columns,
    });
    await ds.query(
      'INSERT INTO `subscription` (id, userId, sourceId) VALUES (UUID(), ?, ?)',
      [userId, id],
    );
    return id;
  };

  const addArticles = async (
    sourceId: string,
    count: number,
    publishedAt: Date | null,
    {
      kind = 'ARTICLE',
      createdAt = publishedAt,
    }: { kind?: string; createdAt?: Date | null } = {},
  ) => {
    const rows = Array.from({ length: count }, () => {
      const id = randomUUID();
      return [
        id,
        sourceId,
        kind,
        id,
        `https://x.example/${id}`,
        publishedAt,
        createdAt,
      ];
    });
    await ds.query(
      'INSERT INTO `article` (id, sourceId, kind, title, url, publishedAt, createdAt) VALUES ?',
      [rows],
    );
    return rows.map(([id]) => id as string);
  };

  const addState = (articleId: string, isSaved: boolean, feedback?: string) =>
    ds.query(
      'INSERT INTO `user_article_state` (id, userId, articleId, isRead, isSaved, feedback) VALUES (UUID(), ?, ?, 1, ?, ?)',
      [userId, articleId, isSaved, feedback ?? null],
    );

  const surviving = async (ids: string[]) => {
    const rows: { id: string }[] = await ds.query(
      'SELECT id FROM `article` WHERE id IN (?)',
      [ids],
    );
    return ids.filter((id) => rows.some((row) => row.id === id));
  };

  it('deletes only old articles nobody saved or rated, and the saved view still lists the saved one', async () => {
    const source = await addSource();
    const recent = await addArticles(
      source,
      KEEP_NEWEST_PER_SOURCE,
      daysAgo(1),
    );
    const insideWindow = await addArticles(source, 1, daysAgo(89));
    const undated = await addArticles(source, 1, null, {
      createdAt: daysAgo(900),
    });
    const [saved, rated, onlyRead, untouched] = await addArticles(
      source,
      4,
      daysAgo(91),
    );
    await addState(saved, true);
    await addState(rated, false, 'CLICKBAIT');
    await addState(onlyRead, false);

    await expect(retention().deleteOldArticles()).resolves.toBe(2);

    const kept = [...recent, ...insideWindow, ...undated, saved, rated];
    await expect(surviving([...kept, onlyRead, untouched])).resolves.toEqual(
      kept,
    );

    const savedView = await feedsService().getArticles(userId, {
      view: 'saved',
    });
    expect(savedView.data.map((article) => article.id)).toEqual([saved]);
  });

  it('keeps the newest articles of each source and kind, whatever their age', async () => {
    const slow = await addSource();
    const slowArticles = await addArticles(
      slow,
      KEEP_NEWEST_PER_SOURCE,
      daysAgo(900),
    );
    const busy = await addSource();
    const digests = await addArticles(busy, 1, daysAgo(900), {
      kind: 'DIGEST',
    });
    const older = await addArticles(busy, 1, daysAgo(401));
    const sameDate = await addArticles(
      busy,
      KEEP_NEWEST_PER_SOURCE + 1,
      daysAgo(400),
    );

    await expect(retention().deleteOldArticles()).resolves.toBe(2);
    await expect(retention().deleteOldArticles()).resolves.toBe(0);

    await expect(surviving([...slowArticles, ...digests])).resolves.toEqual([
      ...slowArticles,
      ...digests,
    ]);
    const byId = [...sameDate].sort();
    await expect(surviving([...older, ...byId])).resolves.toEqual(
      byId.slice(1),
    );
  });

  it('keeps an article that arrived inside the window with an old date', async () => {
    const source = await addSource();
    await addArticles(source, KEEP_NEWEST_PER_SOURCE, daysAgo(1));
    const arrived = await addArticles(source, 1, daysAgo(900), {
      createdAt: daysAgo(89),
    });

    await expect(retention().deleteOldArticles()).resolves.toBe(0);

    await expect(surviving(arrived)).resolves.toEqual(arrived);
  });

  it('keeps an article whose arrival date is unknown', async () => {
    const source = await addSource();
    await addArticles(source, KEEP_NEWEST_PER_SOURCE, daysAgo(1));
    const unknown = await addArticles(source, 1, daysAgo(900), {
      createdAt: null,
    });

    await expect(retention().deleteOldArticles()).resolves.toBe(0);

    await expect(surviving(unknown)).resolves.toEqual(unknown);
  });

  it('deletes again an article that was inserted back with the same id', async () => {
    const source = await addSource();
    await addArticles(source, KEEP_NEWEST_PER_SOURCE, daysAgo(1));
    const [article] = await addArticles(source, 1, daysAgo(900));
    await ds.query(
      'INSERT INTO `deleted_article` (id, sourceId, url) SELECT id, sourceId, url FROM `article` WHERE id = ?',
      [article],
    );

    await expect(retention().deleteOldArticles()).resolves.toBe(1);
  });

  it('deletes nothing when ARTICLE_RETENTION_DAYS is 0', async () => {
    const source = await addSource();
    const articles = await addArticles(
      source,
      KEEP_NEWEST_PER_SOURCE + 1,
      daysAgo(900),
    );

    await expect(retention(0).deleteOldArticles()).resolves.toBe(0);

    await expect(surviving(articles)).resolves.toEqual(articles);
  });

  it.each([
    [
      'a first state row',
      false,
      'INSERT INTO `user_article_state` (id, userId, articleId, isSaved) VALUES (UUID(), ?, ?, 1)',
    ],
    [
      'an existing state row',
      true,
      'UPDATE `user_article_state` SET isSaved = 1 WHERE userId = ? AND articleId = ?',
    ],
  ])(
    'an article being saved during the run survives (%s)',
    async (_name, hasState, save) => {
      const source = await addSource();
      await addArticles(source, KEEP_NEWEST_PER_SOURCE, daysAgo(1));
      const [article] = await addArticles(source, 1, daysAgo(900));
      if (hasState) await addState(article, false);

      const user = ds.createQueryRunner();
      try {
        await user.startTransaction();
        await user.query(save, [userId, article]);
        const run = retention().deleteOldArticles();
        await setTimeout(300);
        await user.commitTransaction();
        await expect(run).resolves.toBe(0);
      } finally {
        await user.release();
      }

      await expect(surviving([article])).resolves.toEqual([article]);
    },
  );

  it.each([
    ['a first state row', false, 'FOR UPDATE'],
    ['a first state row', false, 'FROM user_article_state'],
    ['an existing state row', true, 'FROM user_article_state'],
  ])(
    'saving an article while it is being deleted is a 404 (%s: %s, during %s)',
    async (_name, hasState, statement) => {
      const source = await addSource();
      await addArticles(source, KEEP_NEWEST_PER_SOURCE, daysAgo(1));
      const [article] = await addArticles(
        source,
        RETENTION_BATCH_SIZE,
        daysAgo(900),
      );
      if (hasState) await addState(article, false);
      let save: Promise<unknown> | undefined;

      await retention(
        90,
        duringBatch(statement, () => {
          save = feedsService().setArticleSaved(userId, article, true);
          save.catch(() => undefined);
        }),
      ).deleteOldArticles();

      await expect(save).rejects.toThrow('Article not found');
      await expect(surviving([article])).resolves.toEqual([]);
    },
  );

  it('a source removed during its batch does not deadlock', async () => {
    const source = await addSource();
    await addArticles(source, KEEP_NEWEST_PER_SOURCE + 1, daysAgo(900));
    let removal: Promise<unknown> | undefined;

    await expect(
      retention(
        90,
        duringBatch('FOR UPDATE', () => {
          removal = ds.query('DELETE FROM `source` WHERE id = ?', [source]);
          removal.catch(() => undefined);
        }),
      ).deleteOldArticles(),
    ).resolves.toBe(1);

    await expect(removal).resolves.toBeDefined();
  });

  it('does not wait for a locked article outside the batch', async () => {
    const source = await addSource();
    const [recent] = await addArticles(source, 1, daysAgo(1));
    await addArticles(
      source,
      KEEP_NEWEST_PER_SOURCE - 1 + RETENTION_BATCH_SIZE,
      daysAgo(900),
    );

    const other = ds.createQueryRunner();
    try {
      await other.startTransaction();
      await other.query('SELECT id FROM `article` WHERE id = ? FOR UPDATE', [
        recent,
      ]);
      const run = retention().deleteOldArticles();
      await expect(
        Promise.race([run, setTimeout(10_000, 'still waiting')]),
      ).resolves.toBe(RETENTION_BATCH_SIZE);
    } finally {
      await other.rollbackTransaction();
      await other.release();
    }
  });

  it('two instances running at once share the work without failing', async () => {
    const source = await addSource();
    const expired = RETENTION_BATCH_SIZE * 2 + 1;
    await addArticles(source, KEEP_NEWEST_PER_SOURCE + expired, daysAgo(900));

    const [first, second] = await Promise.all([
      retention().deleteOldArticles(),
      retention().deleteOldArticles(),
    ]);

    expect(first + second).toBe(expired);
    await expect(ds.getRepository(Article).count()).resolves.toBe(
      KEEP_NEWEST_PER_SOURCE,
    );
  });

  describe('fetching a feed that still lists deleted articles', () => {
    let server: Server;
    let baseUrl: string;

    beforeAll(async () => {
      server = createServer((req, res) => {
        const links = [`${baseUrl}/pinned`, `${baseUrl}/undated`];
        if (req.url === '/api') {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(links.map((url) => ({ url, title: 'Item' }))));
          return;
        }
        res.setHeader('content-type', 'application/rss+xml');
        res.end(
          `<?xml version="1.0"?><rss version="2.0"><channel><title>e2e</title>
          <item><title>Pinned</title><link>${links[0]}</link><pubDate>Wed, 01 Jan 2020 00:00:00 GMT</pubDate></item>
          <item><title>Undated</title><link>${links[1]}</link></item>
          </channel></rss>`,
        );
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
      await new Promise((resolve) => server.close(resolve));
    });

    it.each([
      ['RSS', 'INDIVIDUAL', 'INDIVIDUAL', 2],
      ['API', 'INDIVIDUAL', 'INDIVIDUAL', 2],
      ['RSS', 'DIGEST', 'DIGEST', 0],
      ['RSS', 'INDIVIDUAL', 'DIGEST', 2],
      ['API', 'INDIVIDUAL', 'DIGEST', 2],
    ])(
      '%s fetched as %s, then as %s, stores and announces nothing again',
      async (type, before, after, expectedDeleted) => {
        const url = `${baseUrl}/${type === 'API' ? 'api' : 'rss'}`;
        const sourceId = await addSource({
          url,
          type: type as Source['type'],
          deliveryMode: before as Source['deliveryMode'],
        });
        await ds.query(
          "INSERT INTO `webhook` (id, url, secret, triggerType, userId) VALUES (UUID(), 'https://hook.example', 's', 'ALL', ?)",
          [userId],
        );
        const announced: string[] = [];
        const processor = new ScraperProcessor(
          ds.getRepository(Article),
          ds.getRepository(Source),
          ds.getRepository(Subscription),
          ds.getRepository(Webhook),
          {
            add: (name: string) => Promise.resolve(announced.push(name)),
          } as unknown as Queue,
          {
            get: (key: string) =>
              key === 'SSRF_ALLOWED_HOSTS' ? '127.0.0.1' : undefined,
          } as unknown as ConfigService,
          undefined,
          undefined,
          ds,
        );
        const fetchFeed = () =>
          processor.process({
            id: 'job',
            data: { sourceId, url },
            attemptsMade: 0,
            opts: { attempts: 1 },
          } as never);

        await fetchFeed();
        expect(announced.length).toBeGreaterThan(0);
        announced.length = 0;

        await ds.query('UPDATE `article` SET publishedAt = ?, createdAt = ?', [
          daysAgo(900),
          daysAgo(900),
        ]);
        await addArticles(sourceId, KEEP_NEWEST_PER_SOURCE, daysAgo(1));
        await expect(retention().deleteOldArticles()).resolves.toBe(
          expectedDeleted,
        );
        await ds.query('UPDATE `source` SET deliveryMode = ?', [after]);

        await expect(fetchFeed()).resolves.toEqual({ newArticles: 0 });
        expect(announced).toEqual([]);
      },
    );
  });

  it.each(['migrations', 'synchronize'])(
    'upgrading through %s deletes no article that was already stored',
    async (path) => {
      const migrationsDir = join(__dirname, '../src/migrations');
      const before = readdirSync(migrationsDir).filter(
        (file) => file < '1798300350000',
      );
      const database = `${dbName}_${path}`;
      await admin.query(`CREATE DATABASE \`${database}\``);
      let upgraded: DataSource | undefined;
      try {
        const old = await new DataSource({
          ...connection,
          database,
          migrations: before.map((file) => join(migrationsDir, file)),
        }).initialize();
        await old.runMigrations();
        await old.query(
          "INSERT INTO `source` (id, url, name) VALUES ('src', 'https://s.example', 's')",
        );
        await old.query(
          'INSERT INTO `article` (id, sourceId, title, url, publishedAt) VALUES ?',
          [
            Array.from({ length: KEEP_NEWEST_PER_SOURCE + 20 }, (_, i) => [
              `article-${i}`,
              'src',
              'Stored days ago, dated 2001 by the site',
              `https://s.example/${i}`,
              new Date('2001-01-03'),
            ]),
          ],
        );
        await old.destroy();

        upgraded = await new DataSource({
          ...connection,
          database,
          entities: [join(__dirname, '../src/**/*.entity.ts')],
          migrations: [join(migrationsDir, '*.ts')],
          migrationsRun: path === 'migrations',
          synchronize: path === 'synchronize',
        }).initialize();

        await expect(retention(90, upgraded).deleteOldArticles()).resolves.toBe(
          0,
        );
        await expect(upgraded.getRepository(Article).count()).resolves.toBe(
          KEEP_NEWEST_PER_SOURCE + 20,
        );
        // Without an arrival date they would never be deleted at all.
        await expect(
          upgraded.getRepository(Article).countBy({ createdAt: IsNull() }),
        ).resolves.toBe(0);
      } finally {
        await upgraded?.destroy();
        await admin.query(`DROP DATABASE \`${database}\``);
      }
    },
  );
});
