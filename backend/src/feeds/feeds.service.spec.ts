import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { FeedsService } from './feeds.service';
import { DeliveryMode, Source, SourceType } from './entities/source.entity';
import { Subscription } from './entities/subscription.entity';
import { Article, ArticleKind } from './entities/article.entity';
import {
  ArticleFeedback,
  UserArticleState,
} from './entities/user-article-state.entity';
import { CustomFeed, CustomFeedMatchMode } from './entities/custom-feed.entity';
import { Notification } from './entities/notification.entity';

describe('FeedsService', () => {
  let service: FeedsService;
  let sourceRepository: any;
  let subscriptionRepository: any;
  let articleRepository: any;
  let userArticleStateRepository: any;
  let customFeedRepository: any;
  let notificationRepository: any;
  let scraperQueue: any;

  beforeEach(async () => {
    sourceRepository = {
      findOne: jest.fn(),
      save: jest
        .fn()
        .mockImplementation((s) => Promise.resolve({ id: 's-new', ...s })),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    subscriptionRepository = {
      save: jest.fn().mockImplementation((s) => Promise.resolve(s)),
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      count: jest.fn(),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
    };
    articleRepository = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    userArticleStateRepository = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      save: jest
        .fn()
        .mockImplementation((s) =>
          Promise.resolve({ updatedAt: new Date(), ...s }),
        ),
      createQueryBuilder: jest.fn(),
    };
    customFeedRepository = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      save: jest
        .fn()
        .mockImplementation((f) => Promise.resolve({ id: 'cf-1', ...f })),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    notificationRepository = {
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      findOne: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      save: jest.fn().mockImplementation((n) => Promise.resolve(n)),
      update: jest.fn().mockResolvedValue({ affected: 2 }),
    };
    scraperQueue = { add: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FeedsService,
        { provide: getRepositoryToken(Source), useValue: sourceRepository },
        {
          provide: getRepositoryToken(Subscription),
          useValue: subscriptionRepository,
        },
        { provide: getRepositoryToken(Article), useValue: articleRepository },
        {
          provide: getRepositoryToken(UserArticleState),
          useValue: userArticleStateRepository,
        },
        {
          provide: getRepositoryToken(CustomFeed),
          useValue: customFeedRepository,
        },
        {
          provide: getRepositoryToken(Notification),
          useValue: notificationRepository,
        },
        { provide: getQueueToken('scraper'), useValue: scraperQueue },
      ],
    }).compile();

    service = module.get<FeedsService>(FeedsService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('subscribe', () => {
    it('reuses an existing public Source and enqueues a fetch', async () => {
      const existing = { id: 'src-1', url: 'http://rss.com', isPrivate: false };
      sourceRepository.findOne.mockResolvedValueOnce(existing);
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      await service.subscribe('user-1', {
        url: 'http://rss.com',
        name: 'Feed',
        isPrivate: false,
      });

      expect(sourceRepository.save).not.toHaveBeenCalled();
      expect(scraperQueue.add).toHaveBeenCalledWith(
        'fetch',
        expect.objectContaining({ sourceId: 'src-1', url: 'http://rss.com' }),
      );
    });

    it('derives fallback name from hostname when name is omitted', async () => {
      sourceRepository.findOne.mockResolvedValueOnce(null);
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      await service.subscribe('user-1', {
        url: 'https://www.techblog.example/rss.xml',
      });

      const savedSource = sourceRepository.save.mock.calls[0][0];
      expect(savedSource.name).toBe('techblog.example');
      const savedSub = subscriptionRepository.save.mock.calls[0][0];
      expect(savedSub.customName).toBe('techblog.example');
      expect(savedSub.isPaused).toBe(false);
    });

    it('creates an API source with encrypted headers and deliveryMode', async () => {
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      await service.subscribe('user-1', {
        url: 'https://api.example.com/posts',
        type: SourceType.API,
        deliveryMode: DeliveryMode.NOTICE,
        apiConfig: {
          method: 'GET',
          headers: { Authorization: 'Bearer super-secret-token' },
          itemsPath: 'data.items',
          titlePath: 'title',
          urlPath: 'link',
        },
      });

      const savedSource = sourceRepository.save.mock.calls[0][0];
      expect(savedSource.type).toBe(SourceType.API);
      expect(savedSource.deliveryMode).toBe(DeliveryMode.NOTICE);
      expect(savedSource.isPrivate).toBe(true);
      expect(savedSource.apiConfig.headers).toEqual(
        expect.stringMatching(/^v1\./),
      );
      expect(savedSource.apiConfig.headers).not.toContain('super-secret-token');
    });

    it('encrypts authStorageState for a private feed before persisting it', async () => {
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      await service.subscribe('user-1', {
        url: 'http://private.com',
        name: 'Private',
        isPrivate: true,
        authStorageState: JSON.stringify({ cookies: [] }),
      });

      const savedSub = subscriptionRepository.save.mock.calls[0][0];
      expect(savedSub.authStorageState).toEqual(expect.stringMatching(/^v1\./));
      expect(savedSub.authStorageState).not.toContain('cookies');
    });

    it('rejects with ConflictException (409) and creates no row on duplicate subscription', async () => {
      const existing = { id: 'src-1', url: 'http://rss.com', isPrivate: false };
      sourceRepository.findOne.mockResolvedValueOnce(existing);
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-existing',
        user: { id: 'user-1' },
        source: existing,
      });

      await expect(
        service.subscribe('user-1', {
          url: 'http://rss.com',
          name: 'Feed',
          isPrivate: false,
        }),
      ).rejects.toThrow(ConflictException);

      expect(subscriptionRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('updateSubscription', () => {
    it('throws NotFoundException when subscription is not found', async () => {
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      await expect(
        service.updateSubscription('user-1', 'missing-id', {
          customName: 'New Name',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('updates isPaused on subscription without mutating source', async () => {
      const source = {
        id: 'src-1',
        url: 'http://rss.com',
        isPrivate: false,
      };
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-1',
        isPaused: false,
        source,
      });

      const res = await service.updateSubscription('user-1', 'sub-1', {
        isPaused: true,
      });

      expect(res.isPaused).toBe(true);
      expect(sourceRepository.save).not.toHaveBeenCalled();
    });

    it('copies a shared Source instead of mutating it in place', async () => {
      const sharedSource = {
        id: 'src-shared',
        url: 'http://old.com',
        name: 'Shared',
        isPrivate: false,
        selectors: null,
        apiConfig: null,
        deliveryMode: DeliveryMode.INDIVIDUAL,
      };
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-1',
        source: sharedSource,
      });
      subscriptionRepository.count.mockResolvedValueOnce(3);

      await service.updateSubscription('user-1', 'sub-1', {
        url: 'http://new.com',
      });

      expect(sourceRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'http://new.com', isPrivate: true }),
      );
      expect(sharedSource.url).toBe('http://old.com');
    });

    it('edits the Source in place when it is private and solely owned', async () => {
      const ownSource = {
        id: 'src-own',
        url: 'http://old.com',
        name: 'Mine',
        isPrivate: true,
        selectors: null,
        apiConfig: null,
        deliveryMode: DeliveryMode.INDIVIDUAL,
        type: SourceType.RSS,
      };
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-1',
        source: ownSource,
      });
      subscriptionRepository.count.mockResolvedValueOnce(1);

      await service.updateSubscription('user-1', 'sub-1', {
        url: 'http://new.com',
      });

      expect(ownSource.url).toBe('http://new.com');
    });
  });

  describe('refreshSubscription', () => {
    it('throws NotFoundException when subscription is not found', async () => {
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      await expect(
        service.refreshSubscription('user-1', 'missing-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('enqueues fetch for found subscription', async () => {
      const sub = {
        id: 'sub-1',
        source: { id: 'src-1', url: 'https://example.com/rss' },
        authStorageState: 'state-1',
      };
      subscriptionRepository.findOne.mockResolvedValueOnce(sub);

      const res = await service.refreshSubscription('user-1', 'sub-1');
      expect(res).toEqual({ success: true });
      expect(scraperQueue.add).toHaveBeenCalledWith('fetch', {
        url: sub.source.url,
        sourceId: sub.source.id,
        authStorageState: 'state-1',
      });
    });
  });

  describe('deleteSubscription', () => {
    it('throws NotFoundException when subscription is not found', async () => {
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      await expect(
        service.deleteSubscription('user-1', 'missing-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('deleting the last subscription of a public source does not delete the source', async () => {
      const publicSource = {
        id: 'src-public',
        url: 'https://public.example/feed',
        isPrivate: false,
      };
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-pub',
        source: publicSource,
      });

      await service.deleteSubscription('user-1', 'sub-pub');

      expect(subscriptionRepository.delete).toHaveBeenCalledWith('sub-pub');
      expect(sourceRepository.delete).not.toHaveBeenCalled();
    });

    it('deleting the only subscription of a private source deletes that Source row', async () => {
      const privateSource = {
        id: 'src-priv',
        url: 'https://private.example/feed',
        isPrivate: true,
      };
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-priv',
        source: privateSource,
      });
      subscriptionRepository.count.mockResolvedValueOnce(0);

      await service.deleteSubscription('user-1', 'sub-priv');

      expect(subscriptionRepository.delete).toHaveBeenCalledWith('sub-priv');
      expect(sourceRepository.delete).toHaveBeenCalledWith('src-priv');
    });
  });

  describe('getStats', () => {
    it('computes unreadCount, savedCount, sourcesCount, tagsCount and perTagCounts', async () => {
      subscriptionRepository.find.mockResolvedValueOnce([
        {
          id: 'sub-1',
          isPaused: false,
          tags: ['tech', 'ai'],
          source: { id: 'src-1' },
        },
        {
          id: 'sub-2',
          isPaused: true,
          tags: ['tech'],
          source: { id: 'src-2' },
        },
      ]);

      const uasQb: any = {
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(4),
      };
      userArticleStateRepository.createQueryBuilder.mockReturnValue(uasQb);

      const artQb: any = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([
          { sourceId: 'src-1', totalCount: '10', unreadCount: '6' },
          { sourceId: 'src-2', totalCount: '5', unreadCount: '2' },
        ]),
      };
      articleRepository.createQueryBuilder.mockReturnValue(artQb);

      const stats = await service.getStats('user-1');

      expect(stats).toEqual({
        unreadCount: 8,
        savedCount: 4,
        sourcesCount: 1,
        tagsCount: 2,
        perTagCounts: [
          { tag: 'ai', count: 10, unreadCount: 6 },
          { tag: 'tech', count: 15, unreadCount: 8 },
        ],
      });
    });
  });

  describe('article state sync (read / save / feedback)', () => {
    it('throws NotFoundException if article does not exist', async () => {
      articleRepository.findOne.mockResolvedValueOnce(null);
      await expect(
        service.setArticleRead('user-1', 'missing', true),
      ).rejects.toThrow(NotFoundException);
    });

    it('creates state row when missing and updates isRead / isSaved / feedback', async () => {
      articleRepository.findOne.mockResolvedValue({ id: 'art-1' });
      userArticleStateRepository.findOne.mockResolvedValueOnce(null);

      const readRes = await service.setArticleRead('user-1', 'art-1', true);
      expect(readRes.isRead).toBe(true);
      expect(readRes.isSaved).toBe(false);

      userArticleStateRepository.findOne.mockResolvedValueOnce({
        id: 'uas-1',
        isRead: true,
        isSaved: false,
        feedback: null,
      });
      const saveRes = await service.setArticleSaved('user-1', 'art-1', true);
      expect(saveRes.isSaved).toBe(true);

      userArticleStateRepository.findOne.mockResolvedValueOnce({
        id: 'uas-1',
        isRead: true,
        isSaved: true,
        feedback: null,
      });
      const fbRes = await service.setArticleFeedback(
        'user-1',
        'art-1',
        ArticleFeedback.RELEVANT,
      );
      expect(fbRes.feedback).toBe(ArticleFeedback.RELEVANT);
    });
  });

  describe('getArticles', () => {
    function buildQb(rows: any[] = [], total = rows.length) {
      return {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([rows, total]),
        getMany: jest.fn().mockResolvedValue(rows),
        getRawMany: jest.fn().mockResolvedValue([]),
      };
    }

    it('searches title/content and includes flattened userState', async () => {
      const articleQb = buildQb([
        {
          id: 'a1',
          kind: ArticleKind.ARTICLE,
          title: 'Term match',
          url: 'https://example.com/1',
          content: 'body',
          imageUrl: null,
          publishedAt: new Date('2026-01-01T00:00:00Z'),
          source: { id: 'src-1', name: 'Src' },
          userStates: [
            {
              isRead: true,
              isSaved: false,
              feedback: ArticleFeedback.RELEVANT,
            },
          ],
        },
      ]);
      const subQb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([{ source: { id: 'src-1' } }]),
      };
      subscriptionRepository.createQueryBuilder.mockReturnValue(subQb);
      articleRepository.createQueryBuilder.mockReturnValue(articleQb);

      const res = await service.getArticles('user-1', {
        search: 'term',
        limit: 9999,
      });

      const sql = articleQb.andWhere.mock.calls[0][0] as string;
      expect(sql).toContain('article.content');
      expect(sql).not.toContain('description');
      expect(articleQb.take).toHaveBeenCalledWith(100);
      expect(res.data[0]).toEqual(
        expect.objectContaining({
          id: 'a1',
          isRead: true,
          isSaved: false,
          feedback: ArticleFeedback.RELEVANT,
        }),
      );
    });

    async function searchCondition(search: string) {
      const articleQb = buildQb([]);
      subscriptionRepository.createQueryBuilder.mockReturnValue({
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([{ source: { id: 'src-1' } }]),
      });
      articleRepository.createQueryBuilder.mockReturnValue(articleQb);
      await service.getArticles('user-1', { search });
      return articleQb.andWhere.mock.calls[0] as [
        string,
        Record<string, string>,
      ];
    }

    it.each([
      ['a 4-letter word', 'rust', 'rust'],
      ['a 3-letter word, the shortest InnoDB indexes', 'gpt', 'gpt'],
      ['a dotted term', 'node.js', 'node'],
      ['a hyphenated term', 'gpt-4', 'gpt'],
      ['an operator that is a syntax error for InnoDB', 'rust *', 'rust'],
      ['a searchable word next to a CJK one', 'openai 東京', 'openai'],
      ['a word with combining vowel signs', 'सरकार', 'सरकार'],
      [
        'the meaningful words of a Portuguese phrase',
        'por que a inflação não cai',
        'inflação cai',
      ],
      [
        'the meaningful words of an accented Spanish question',
        'por qué sube la inflación',
        'sube inflación',
      ],
      [
        'the meaningful words of Portuguese typed without accents',
        'nao sobe mas cai, por quê',
        'sobe cai',
      ],
      [
        'words that differ from a function word only by an accent',
        'Pará pôr uña',
        'Pará pôr uña',
      ],
      [
        'the meaningful words of a Spanish phrase',
        'Una guía para las elecciones',
        'guía elecciones',
      ],
    ])('uses MATCH for %s', async (_case, search, words) => {
      const [sql, params] = await searchCondition(search);
      expect(sql).toContain('MATCH(article.title, article.content)');
      expect(sql).not.toContain('LIKE');
      expect(Object.values(params)).toEqual([words]);
    });

    it.each([
      ['a 2-letter word', 'ai'],
      ['only stopwords', 'The Who'],
      ['only Portuguese function words', 'Para que não'],
      ['only punctuation around a short word', 'c++'],
      ['only an operator', '*'],
      ['Chinese', '人工智能'],
      ['Japanese', 'ニュース速報'],
      ['Korean', '인공지능'],
      ['Thai', 'ประเทศไทย'],
    ])('falls back to LIKE for %s', async (_case, search) => {
      const [sql, params] = await searchCondition(search);
      expect(sql).toContain('LIKE');
      expect(sql).not.toContain('MATCH');
      expect(Object.values(params)).toEqual([`%${search}%`]);
    });

    it('filters whole tag with FIND_IN_SET', async () => {
      const subQb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      };
      subscriptionRepository.createQueryBuilder.mockReturnValue(subQb);

      await service.getArticles('user-1', { tag: 'news' });

      expect(subQb.andWhere).toHaveBeenCalledWith(
        'FIND_IN_SET(:tag, subscription.tags) > 0',
        { tag: 'news' },
      );
    });

    it('applies view=unread and view=saved filters', async () => {
      const subQb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([{ source: { id: 'src-1' } }]),
      };
      subscriptionRepository.createQueryBuilder.mockReturnValue(subQb);

      const unreadQb = buildQb([]);
      articleRepository.createQueryBuilder.mockReturnValueOnce(unreadQb);
      await service.getArticles('user-1', { view: 'unread' });
      expect(unreadQb.andWhere).toHaveBeenCalledWith(
        '(uas.id IS NULL OR uas.isRead = :isRead)',
        { isRead: false },
      );

      const savedQb = buildQb([]);
      articleRepository.createQueryBuilder.mockReturnValueOnce(savedQb);
      await service.getArticles('user-1', { view: 'saved' });
      expect(savedQb.andWhere).toHaveBeenCalledWith('uas.isSaved = :isSaved', {
        isSaved: true,
      });
    });

    it('groups articles by clusterId when clustered=true', async () => {
      const subQb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([{ source: { id: 'src-1' } }]),
      };
      subscriptionRepository.createQueryBuilder.mockReturnValue(subQb);

      const t1 = new Date('2026-01-02T00:00:00Z');
      const t2 = new Date('2026-01-01T00:00:00Z');
      const artQb = buildQb([
        { id: 'a1', clusterId: 'c1', publishedAt: t1, source: { id: 'src-1' } },
        { id: 'a2', clusterId: 'c1', publishedAt: t2, source: { id: 'src-2' } },
        { id: 'a3', clusterId: null, publishedAt: t2, source: { id: 'src-1' } },
      ]);
      articleRepository.createQueryBuilder.mockReturnValueOnce(artQb);

      const res = await service.getArticles('user-1', { clustered: true });
      expect(res.total).toBe(2);
      const clusteredItem = res.data.find((d: any) => d.id === 'a1');
      expect(clusteredItem?.clusterCount).toBe(2);
    });

    it('filters subscriptions using customFeedId with matchMode=ALL', async () => {
      const subQb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          { id: 'sub-1', tags: ['tech', 'ai'], source: { id: 'src-1' } },
          { id: 'sub-2', tags: ['tech'], source: { id: 'src-2' } },
        ]),
      };
      subscriptionRepository.createQueryBuilder.mockReturnValue(subQb);
      customFeedRepository.findOne.mockResolvedValueOnce({
        id: 'cf-1',
        subscriptionIds: ['sub-1', 'sub-2'],
        tags: ['tech', 'ai'],
        matchMode: CustomFeedMatchMode.ALL,
      });

      const artQb = buildQb([]);
      articleRepository.createQueryBuilder.mockReturnValueOnce(artQb);

      await service.getArticles('user-1', { customFeedId: 'cf-1' });
      expect(artQb.where).toHaveBeenCalledWith('source.id IN (:...sourceIds)', {
        sourceIds: ['src-1'],
      });
    });
  });

  describe('testSource', () => {
    it('throws BadRequestException when SSRF guard blocks a private IP', async () => {
      await expect(
        service.testSource({ url: 'http://127.0.0.1/feed.xml' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('previews API JSON response mapped via dot-paths', async () => {
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              items: [
                { id: 1, title: 'One', link: 'https://8.8.8.8/1' },
                { id: 2, title: 'Two', link: 'https://8.8.8.8/2' },
                { id: 3, title: 'Three', link: 'https://8.8.8.8/3' },
                { id: 4, title: 'Four', link: 'https://8.8.8.8/4' },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

      try {
        const res = await service.testSource({
          url: 'https://8.8.8.8/api/posts',
          type: SourceType.API,
          apiConfig: {
            itemsPath: 'data.items',
            titlePath: 'title',
            urlPath: 'link',
          },
        });
        expect(res.ok).toBe(true);
        expect(res.status).toBe(200);
        expect(res.items).toHaveLength(3);
        expect(res.items[0].title).toBe('One');
      } finally {
        fetchSpy.mockRestore();
      }
    });
  });

  describe('Custom Feeds & Notifications', () => {
    it('creates, updates, and deletes a custom feed', async () => {
      const created = await service.createCustomFeed('user-1', {
        name: 'AI News',
        tags: ['ai'],
        notifyEnabled: true,
      });
      expect(created.name).toBe('AI News');

      customFeedRepository.findOne.mockResolvedValueOnce({
        id: 'cf-1',
        name: 'AI News',
        notifyEnabled: true,
      });
      const updated = await service.updateCustomFeed('user-1', 'cf-1', {
        name: 'ML News',
      });
      expect(updated.name).toBe('ML News');

      customFeedRepository.findOne.mockResolvedValueOnce({ id: 'cf-1' });
      const del = await service.deleteCustomFeed('user-1', 'cf-1');
      expect(del).toEqual({ success: true });
    });

    it('lists notifications and marks one or all as read', async () => {
      notificationRepository.findAndCount.mockResolvedValueOnce([
        [{ id: 'n1', title: 'Alert', isRead: false }],
        1,
      ]);
      notificationRepository.count.mockResolvedValueOnce(1);

      const list = await service.getNotifications('user-1', {
        unreadOnly: true,
      });
      expect(list.unreadCount).toBe(1);
      expect(list.data).toHaveLength(1);

      notificationRepository.findOne.mockResolvedValueOnce({
        id: 'n1',
        isRead: false,
      });
      const one = await service.markNotificationRead('user-1', 'n1');
      expect(one).toEqual({ success: true, id: 'n1' });

      const all = await service.markAllNotificationsRead('user-1');
      expect(all).toEqual({ success: true, affected: 2 });
    });

    it('excludes hideFromTimeline subscriptions from central timeline unless customFeedId is provided', async () => {
      const subVisible = {
        id: 'sub-vis',
        hideFromTimeline: false,
        tags: ['news'],
        source: { id: 'src-vis', name: 'Main News' },
      };
      const subHidden = {
        id: 'sub-hid',
        hideFromTimeline: true,
        tags: ['anime'],
        source: { id: 'src-hid', name: 'Hidden Anime' },
      };

      const subQb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([subVisible, subHidden]),
      };
      subscriptionRepository.createQueryBuilder.mockReturnValue(subQb);

      const artQb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      };
      articleRepository.createQueryBuilder.mockReturnValue(artQb);

      await service.getArticles('user-1', { view: 'all' });
      expect(artQb.where).toHaveBeenCalledWith('source.id IN (:...sourceIds)', {
        sourceIds: ['src-vis'],
      });

      customFeedRepository.findOne.mockResolvedValueOnce({
        id: 'cf-anime',
        subscriptionIds: ['sub-hid'],
        tags: [],
        matchMode: 'ANY',
      });
      await service.getArticles('user-1', {
        view: 'all',
        customFeedId: 'cf-anime',
      });
      expect(artQb.where).toHaveBeenLastCalledWith(
        'source.id IN (:...sourceIds)',
        { sourceIds: ['src-hid'] },
      );
    });
  });
});
