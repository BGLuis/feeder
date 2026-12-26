import { randomBytes } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { AdminService } from '../src/admin/admin.service';
import { Article } from '../src/feeds/entities/article.entity';
import { Source } from '../src/feeds/entities/source.entity';
import { Subscription } from '../src/feeds/entities/subscription.entity';
import { FeedsScheduler } from '../src/feeds/feeds.scheduler';
import { FeedsService } from '../src/feeds/feeds.service';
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
