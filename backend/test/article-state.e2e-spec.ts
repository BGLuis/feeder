import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { NotFoundException } from '@nestjs/common';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { deduplicatePreSync } from '../src/database/deduplicate-subscriptions';
import { Article } from '../src/feeds/entities/article.entity';
import { CustomFeed } from '../src/feeds/entities/custom-feed.entity';
import { Notification } from '../src/feeds/entities/notification.entity';
import { Source } from '../src/feeds/entities/source.entity';
import { Subscription } from '../src/feeds/entities/subscription.entity';
import { UserArticleState } from '../src/feeds/entities/user-article-state.entity';
import { UpdateSubscriptionDto } from '../src/feeds/dto/feeds.dto';
import { FeedsService } from '../src/feeds/feeds.service';
import { matchesSubscriptionFilter } from '../src/feeds/subscription-filter.helper';
import { UniqueUserArticleState1798300100000 } from '../src/migrations/1798300100000-UniqueUserArticleState';

// Same requirements as pipeline.e2e-spec.ts: the rules here live in SQL and in
// a unique index, which mocked repositories cannot check.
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

const me = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';

describe('Article read/saved state against MySQL (e2e)', () => {
  let admin: DataSource;
  let ds: DataSource;
  let service: FeedsService;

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

  afterAll(async () => {
    await ds?.destroy();
    await admin?.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await admin?.destroy();
  });

  // me follows tech, news and hidden; nobody follows foreign.
  // Each source has an "-old" and a "-new" article around 2026-01-02.
  beforeEach(async () => {
    await ds.query('INSERT INTO user (id, email) VALUES (?, ?), (?, ?)', [
      me,
      'me@example.com',
      other,
      'other@example.com',
    ]);
    for (const id of ['tech', 'news', 'hidden', 'foreign']) {
      await ds.query('INSERT INTO source (id, url, name) VALUES (?, ?, ?)', [
        id,
        `https://${id}.example`,
        id,
      ]);
      await ds.query(
        `INSERT INTO article (id, title, url, sourceId, publishedAt)
         VALUES (?, 't', 'o', ?, '2026-01-01'), (?, 't', 'n', ?, '2026-01-03')`,
        [`${id}-old`, id, `${id}-new`, id],
      );
      if (id === 'foreign') continue;
      await ds.query(
        `INSERT INTO subscription (id, userId, sourceId, tags, hideFromTimeline)
         VALUES (?, ?, ?, ?, ?)`,
        [`sub-${id}`, me, id, id, id === 'hidden'],
      );
    }
    await ds.query(
      "INSERT INTO subscription (id, userId, sourceId) VALUES ('sub-other', ?, 'tech')",
      [other],
    );
  });

  afterEach(async () => {
    await ds.query('DELETE FROM source');
    await ds.query('DELETE FROM user');
  });

  const idsWith = async (flag: 'isRead' | 'isSaved', userId = me) => {
    const rows: { articleId: string }[] = await ds.query(
      `SELECT articleId FROM user_article_state WHERE userId = ? AND ${flag} = 1 ORDER BY articleId`,
      [userId],
    );
    return rows.map((row) => row.articleId);
  };

  it('an article marked read leaves the unread view and is back once marked unread', async () => {
    const unreadIds = async () =>
      (await service.getArticles(me, { view: 'unread' })).data.map((a) => a.id);

    await service.setArticleRead(me, 'tech-old', true);
    expect((await unreadIds()).sort()).toEqual([
      'news-new',
      'news-old',
      'tech-new',
    ]);

    await service.setArticleRead(me, 'tech-old', false);
    expect(await unreadIds()).toContain('tech-old');
  });

  it('concurrent first changes to one article all survive in a single row', async () => {
    await Promise.all([
      service.setArticleRead(me, 'tech-old', true),
      service.setArticleSaved(me, 'tech-old', true),
      service.setArticleRead(me, 'tech-old', true),
      service.setArticleSaved(me, 'tech-old', true),
    ]);

    const rows = await ds.query(
      'SELECT isRead, isSaved FROM user_article_state',
    );
    expect(rows).toEqual([{ isRead: 1, isSaved: 1 }]);
  });

  it('refuses to change an article of a source the user does not follow', async () => {
    await expect(
      service.setArticleRead(me, 'foreign-old', true),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.setArticleRead(other, 'news-old', true),
    ).rejects.toThrow(NotFoundException);
    expect(await idsWith('isRead')).toEqual([]);
  });

  describe('mark-read', () => {
    const before = new Date('2026-01-02T00:00:00Z');

    it('leaves newer articles, hidden feeds and other users alone, and keeps saved flags', async () => {
      await service.setArticleSaved(me, 'tech-old', true);

      await service.markArticlesRead(me, { before });

      expect(await idsWith('isRead')).toEqual(['news-old', 'tech-old']);
      expect(await idsWith('isSaved')).toEqual(['tech-old']);
      expect(await idsWith('isRead', other)).toEqual([]);
    });

    it('includes an article published exactly at "before" and one without a date', async () => {
      await ds.query(
        "UPDATE article SET publishedAt = NULL WHERE id = 'news-new'",
      );

      await service.markArticlesRead(me, {
        before: new Date('2026-01-01T00:00:00Z'),
      });

      expect(await idsWith('isRead')).toEqual([
        'news-new',
        'news-old',
        'tech-old',
      ]);
    });

    it.each([false, true])(
      'covers the whole list when "before" is its newest date, as the reader sends it (clustered: %s)',
      async (clustered) => {
        await ds.getRepository(Article).update('tech-new', {
          publishedAt: new Date('2026-01-04T10:00:00.700Z'),
          clusterId: 'c1',
        });
        await ds.getRepository(Article).update('news-new', { clusterId: 'c1' });
        await ds.query(
          "UPDATE article SET publishedAt = NULL WHERE id = 'news-old'",
        );
        const { data } = JSON.parse(
          JSON.stringify(await service.getArticles(me, { clustered })),
        ) as { data: { publishedAt: string | null }[] };
        const newest = Math.max(
          0,
          ...data.map((a) => Date.parse(a.publishedAt ?? '') || 0),
        );

        await service.markArticlesRead(me, { before: new Date(newest) });

        expect((await service.getStats(me)).unreadCount).toBe(0);
      },
    );

    it('is limited to the tag or to the source', async () => {
      await service.markArticlesRead(me, { before, tag: 'tech' });
      expect(await idsWith('isRead')).toEqual(['tech-old']);

      await service.markArticlesRead(me, { before, sourceId: 'hidden' });
      expect(await idsWith('isRead')).toEqual(['hidden-old', 'tech-old']);

      await service.markArticlesRead(me, { before, sourceId: 'foreign' });
      expect(await idsWith('isRead')).toEqual(['hidden-old', 'tech-old']);
    });
  });

  it('the unread count of a tag reaches zero once the tag is marked read, even with a hidden feed in it', async () => {
    await ds.query(
      "UPDATE subscription SET tags = 'tech' WHERE id = 'sub-hidden'",
    );
    const unreadTech = async () =>
      (await service.getStats(me)).perTagCounts.find((t) => t.tag === 'tech')
        ?.unreadCount;
    expect(await unreadTech()).toBe(2);

    await service.markArticlesRead(me, { before: new Date(), tag: 'tech' });

    expect(await unreadTech()).toBe(0);
    expect(await idsWith('isRead')).toEqual(['tech-new', 'tech-old']);
  });

  describe('subscription filter', () => {
    const listed = async (userId = me, query = {}) =>
      (await service.getArticles(userId, query)).data.map((a) => a.id).sort();
    const setFilter = (filter: UpdateSubscriptionDto) =>
      service.updateSubscription(me, 'sub-tech', filter);

    beforeEach(async () => {
      await ds.query(
        "UPDATE article SET title = 'Grande PROMOÇÃO', imageUrl = 'https://img' WHERE id = 'tech-new'",
      );
      await ds.query(
        "UPDATE article SET content = 'sem imagem, 100% promocao' WHERE id = 'tech-old'",
      );
    });

    it('hides articles from the list and the counters of that user only', async () => {
      await setFilter({ filterHasImage: true });

      expect(await listed()).toEqual(['news-new', 'news-old', 'tech-new']);
      expect(await listed(me, { clustered: true })).not.toContain('tech-old');
      expect((await service.getStats(me)).unreadCount).toBe(3);
      expect(await service.getUnreadCounts(me)).toContainEqual({
        subscriptionId: 'sub-tech',
        sourceId: 'tech',
        unreadCount: 1,
      });
      expect(await listed(other)).toEqual(['tech-new', 'tech-old']);
    });

    it.each([
      [['promoção'], ['tech-new', 'tech-old']],
      [['grande', 'inexistente'], ['tech-new']],
      [['100%'], ['tech-old']],
      [['%'], ['tech-old']],
      [['_'], []],
      [['!'], []],
      [['inexistente'], []],
      [[' '], ['tech-new', 'tech-old']],
    ])('keywords %j list %j, as they do for webhooks', async (words, ids) => {
      await setFilter({ filterKeywords: words });

      expect(await listed(me, { tag: 'tech' })).toEqual(ids);

      const sub = await ds
        .getRepository(Subscription)
        .findOneByOrFail({ id: 'sub-tech' });
      const articles = await ds
        .getRepository(Article)
        .findBy({ source: { id: 'tech' } });
      expect(
        articles
          .filter((article) => matchesSubscriptionFilter(sub, article))
          .map((article) => article.id)
          .sort(),
      ).toEqual(ids);
    });

    it('requires an image and a keyword when both are set, until cleared', async () => {
      await setFilter({ filterHasImage: true, filterKeywords: ['100%'] });
      expect(await listed(me, { tag: 'tech' })).toEqual([]);

      await setFilter({ filterHasImage: false, filterKeywords: [] });
      expect(await listed(me, { tag: 'tech' })).toEqual([
        'tech-new',
        'tech-old',
      ]);
    });

    it('does not mark as read what it hides', async () => {
      await setFilter({ filterHasImage: true });
      await service.markArticlesRead(me, { before: new Date(), tag: 'tech' });
      expect(await idsWith('isRead')).toEqual(['tech-new']);
    });

    it('still lists a saved article, and lets digests through', async () => {
      await service.setArticleSaved(me, 'tech-old', true);
      await setFilter({ filterHasImage: true });
      expect(await listed(me, { view: 'saved' })).toEqual(['tech-old']);

      await ds.query(
        "UPDATE article SET kind = 'DIGEST' WHERE id = 'tech-old'",
      );
      expect(await listed(me, { tag: 'tech' })).toContain('tech-old');
    });
  });

  it('import sets flags, never clears them, and ignores what the user does not follow', async () => {
    await service.setArticleRead(me, 'tech-old', true);
    await service.setArticleSaved(me, 'news-old', true);

    await service.importArticleStates(me, {
      readIds: ['news-old', 'news-old', 'foreign-old', 'missing'],
      savedIds: ['tech-old', 'news-new'],
    });
    expect(await idsWith('isRead')).toEqual(['news-old', 'tech-old']);
    expect(await idsWith('isSaved')).toEqual([
      'news-new',
      'news-old',
      'tech-old',
    ]);

    await service.importArticleStates(me, { readIds: [], savedIds: [] });
    expect(await idsWith('isRead')).toHaveLength(2);
  });

  it('unread-counts matches a manual COUNT per subscription', async () => {
    await service.setArticleRead(me, 'tech-old', true);
    await service.setArticleSaved(me, 'news-old', true);
    await service.setArticleRead(other, 'tech-new', true);

    const manual: { id: string; unread: string }[] = await ds.query(
      `SELECT s.id, COUNT(*) AS unread FROM subscription s
       JOIN article a ON a.sourceId = s.sourceId
       WHERE s.userId = ? AND NOT EXISTS (
         SELECT 1 FROM user_article_state u
         WHERE u.articleId = a.id AND u.userId = s.userId AND u.isRead = 1)
       GROUP BY s.id ORDER BY s.id`,
      [me],
    );
    const counts = await service.getUnreadCounts(me);

    expect(
      counts
        .map((c) => ({ id: c.subscriptionId, unread: String(c.unreadCount) }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual(manual.map((m) => ({ ...m, unread: String(m.unread) })));
    expect(counts.find((c) => c.subscriptionId === 'sub-tech')).toEqual({
      subscriptionId: 'sub-tech',
      sourceId: 'tech',
      unreadCount: 1,
    });
  });

  describe('unique (user, article) index on a database with duplicates', () => {
    const migration = new UniqueUserArticleState1798300100000();

    const revertAndDuplicate = async () => {
      const runner = ds.createQueryRunner();
      await migration.down(runner);
      await runner.release();
      await ds.query(
        `INSERT INTO user_article_state (id, userId, articleId, isRead, isSaved, feedback, updatedAt) VALUES
         ('1', ?, 'tech-old', 1, 0, 'RELEVANT', '2026-01-01'),
         ('2', ?, 'tech-old', 0, 1, 'CLICKBAIT', '2026-01-02'),
         ('3', ?, 'tech-old', 0, 0, NULL, '2026-01-03'),
         ('4', ?, 'news-old', 0, 1, NULL, '2026-01-01'),
         ('5', ?, 'tech-old', 0, 0, NULL, '2026-01-01')`,
        [me, me, me, me, other],
      );
    };

    const expectMerged = async () => {
      const rows = await ds.query(
        'SELECT id, isRead, isSaved, feedback FROM user_article_state ORDER BY id',
      );
      expect(rows).toEqual([
        { id: '1', isRead: 1, isSaved: 1, feedback: 'CLICKBAIT' },
        { id: '4', isRead: 0, isSaved: 1, feedback: null },
        { id: '5', isRead: 0, isSaved: 0, feedback: null },
      ]);
      const pending = await ds.driver.createSchemaBuilder().log();
      expect(pending.upQueries.map((q) => q.query)).toEqual([]);
    };

    it('the migration merges them without losing a flag', async () => {
      await revertAndDuplicate();
      const runner = ds.createQueryRunner();
      await migration.up(runner);
      await runner.release();
      await expectMerged();
    });

    // synchronize drops and recreates the index in two statements, which MySQL
    // refuses because the index backs a foreign key: development would not boot.
    it('the development hook leaves synchronize nothing to do', async () => {
      await revertAndDuplicate();
      await deduplicatePreSync({
        host: connection.host,
        port: connection.port,
        user: connection.username,
        password: connection.password,
        database: dbName,
      });
      await expectMerged();
    });
  });
});
