import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import {
  BadGatewayException,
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
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    subscriptionRepository = {
      save: jest.fn().mockImplementation((s) => Promise.resolve(s)),
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      count: jest.fn(),
      existsBy: jest.fn().mockResolvedValue(true),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
    };
    articleRepository = {
      createQueryBuilder: jest.fn(),
    };
    userArticleStateRepository = {
      find: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue(undefined),
      findOneByOrFail: jest.fn(),
      query: jest.fn().mockResolvedValue(undefined),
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

  describe('what a response reveals about a source', () => {
    const scraping = {
      id: 'src-1',
      url: 'http://site.com',
      name: 'Site',
      type: SourceType.SCRAPE,
      deliveryMode: DeliveryMode.INDIVIDUAL,
      isPrivate: false,
      selectors: { script: 'return secretScript()' },
      apiConfig: { body: 'secretBody' },
    };
    const secrets = /authStorageState|apiConfig|secretScript|secretBody/;

    it('findAll returns the health of a source whose last fetch failed', async () => {
      const lastErrorAt = new Date('2026-01-01T00:00:00Z');
      const nextFetchAt = new Date('2026-01-03T00:00:00Z');
      subscriptionRepository.find.mockResolvedValueOnce([
        {
          id: 'sub-1',
          source: {
            ...scraping,
            lastFetchAt: null,
            nextFetchAt,
            consecutiveMisses: 2,
            lastError: 'HTTP 503',
            lastErrorAt,
          },
        },
      ]);

      const [sub] = await service.findAll('user-1');

      expect(sub.source).toMatchObject({
        lastError: 'HTTP 503',
        lastErrorAt,
        nextFetchAt,
        lastFetchAt: null,
        consecutiveMisses: 2,
      });
    });

    it('findAll hides the settings of a public source, which another user may have written', async () => {
      subscriptionRepository.find.mockResolvedValueOnce([
        { id: 'sub-1', authStorageState: 'v1.cipher', source: scraping },
      ]);

      const [sub] = await service.findAll('user-1');

      expect(JSON.stringify(sub)).not.toMatch(secrets);
      expect(sub.source).not.toHaveProperty('selectors');
      expect(sub.source.hasHiddenConfig).toBe(true);
    });

    // Playwright quotes the selector it could not use.
    it.each([
      'page.$$: Unexpected token "" while parsing css selector "div[secret=". Did you mean to CSS.escape it?',
      "elementHandle.$: SyntaxError: Failed to execute 'querySelectorAll' on 'Document': 'a:secret(1)' is not a valid selector.",
      'page.$$: Target page, context or browser has been closed',
    ])(
      'findAll does not quote a hidden selector through lastError: %s',
      async (lastError) => {
        const failing = { ...scraping, lastError };
        subscriptionRepository.find.mockResolvedValueOnce([
          { id: 'sub-1', source: failing },
          { id: 'sub-2', source: { ...failing, isPrivate: true } },
        ]);

        const [shared, own] = await service.findAll('user-1');

        expect(shared.source.lastError).toBe(
          'Could not extract items from this page',
        );
        expect(own.source.lastError).toBe(lastError);
      },
    );

    it('findAll returns the selectors of a private source to its owner, but never its API config or session', async () => {
      const selectors = { item: 'article' };
      subscriptionRepository.find.mockResolvedValueOnce([
        {
          id: 'sub-1',
          authStorageState: 'v1.cipher',
          source: { ...scraping, isPrivate: true, selectors },
        },
      ]);

      const [sub] = await service.findAll('user-1');

      expect(sub.source.selectors).toEqual(selectors);
      expect(sub.source.hasHiddenConfig).toBe(false);
      expect(JSON.stringify(sub)).not.toMatch(secrets);
    });

    it('subscribe does not return the settings of the public source it reuses', async () => {
      sourceRepository.findOne.mockResolvedValueOnce(scraping);
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      const res = await service.subscribe('user-2', { url: scraping.url });

      expect(res.source.id).toBe('src-1');
      expect(JSON.stringify(res)).not.toMatch(secrets);
    });

    it('subscribe does not return the stored session of a private feed', async () => {
      subscriptionRepository.findOne.mockResolvedValueOnce(null);

      const res = await service.subscribe('user-1', {
        url: 'http://private.com',
        isPrivate: true,
        authStorageState: JSON.stringify({ cookies: [] }),
      });

      expect(res).not.toHaveProperty('authStorageState');
    });

    it('updateSubscription does not return the settings of a public source', async () => {
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-1',
        authStorageState: 'v1.cipher',
        source: scraping,
      });

      const res = await service.updateSubscription('user-1', 'sub-1', {
        customName: 'Renamed',
      });

      expect(res.customName).toBe('Renamed');
      expect(JSON.stringify(res)).not.toMatch(secrets);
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

    it('sets a filter without copying the shared source', async () => {
      const source = { id: 'src-1', url: 'http://rss.com', isPrivate: false };
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-1',
        source,
      });

      const res = await service.updateSubscription('user-1', 'sub-1', {
        filterHasImage: true,
        filterKeywords: [' angular ', 'angular', ''],
      });

      expect(res).toMatchObject({
        filterHasImage: true,
        filterKeywords: ['angular'],
        source: { id: 'src-1' },
      });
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

    describe('public source with settings the user cannot see', () => {
      const shared = {
        id: 'src-shared',
        url: 'http://site.com',
        name: 'Shared',
        type: SourceType.SCRAPE,
        isPrivate: false,
        selectors: { script: 'return secretScript()' },
        apiConfig: null,
        deliveryMode: DeliveryMode.INDIVIDUAL,
      };

      beforeEach(() => {
        subscriptionRepository.findOne.mockResolvedValueOnce({
          id: 'sub-1',
          source: shared,
        });
        subscriptionRepository.count.mockResolvedValue(2);
      });

      it.each([
        ['a new delivery mode', { deliveryMode: DeliveryMode.DIGEST }],
        ['a new url', { url: 'http://attacker.com' }],
        ['selectors: null', { selectors: null }],
      ])(
        'rejects %s: the private copy would reveal or lose them',
        async (_, data) => {
          await expect(
            service.updateSubscription('user-1', 'sub-1', data),
          ).rejects.toThrow(BadRequestException);

          expect(sourceRepository.save).not.toHaveBeenCalled();
          expect(subscriptionRepository.save).not.toHaveBeenCalled();
        },
      );

      it('rejects selectors for an API source: they would turn it into a scrape', async () => {
        subscriptionRepository.findOne.mockReset().mockResolvedValueOnce({
          id: 'sub-1',
          source: {
            ...shared,
            type: SourceType.API,
            selectors: null,
            apiConfig: { itemsPath: 'data' },
          },
        });

        await expect(
          service.updateSubscription('user-1', 'sub-1', {
            deliveryMode: DeliveryMode.DIGEST,
            selectors: { item: 'article' },
          }),
        ).rejects.toThrow(BadRequestException);
      });

      it('replaces them in a private copy when the user brings their own', async () => {
        const selectors = { item: 'article' };

        const res = await service.updateSubscription('user-1', 'sub-1', {
          deliveryMode: DeliveryMode.DIGEST,
          selectors,
        });

        expect(res.source).toMatchObject({
          isPrivate: true,
          type: SourceType.SCRAPE,
          deliveryMode: DeliveryMode.DIGEST,
          selectors,
        });
        expect(shared.selectors.script).toBe('return secretScript()');
      });
    });

    it.each([
      { url: 'http://new.com' },
      { type: SourceType.SCRAPE },
      { deliveryMode: DeliveryMode.NOTICE },
      { selectors: { item: 'li' } },
      { apiConfig: { itemsPath: 'items' } },
    ])('makes the next fetch a full one after changing %j', async (change) => {
      subscriptionRepository.findOne.mockResolvedValueOnce({
        id: 'sub-1',
        source: {
          id: 'src-own',
          url: 'http://old.com',
          isPrivate: true,
          type: SourceType.RSS,
          etag: '"v1"',
          lastModified: 'Wed, 21 Oct 2026 07:28:00 GMT',
        },
      });
      subscriptionRepository.count.mockResolvedValueOnce(1);

      await service.updateSubscription('user-1', 'sub-1', change);

      expect(sourceRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'src-own',
          etag: null,
          lastModified: null,
        }),
      );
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
    it('computes the counters, leaving feeds hidden from the timeline out of the unread ones', async () => {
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
        {
          id: 'sub-3',
          isPaused: false,
          hideFromTimeline: true,
          tags: ['tech'],
          source: { id: 'src-3' },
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
          { sourceId: 'src-3', totalCount: '100', unreadCount: '100' },
        ]),
      };
      articleRepository.createQueryBuilder.mockReturnValue(artQb);

      const stats = await service.getStats('user-1');

      expect(stats).toEqual({
        unreadCount: 8,
        savedCount: 4,
        sourcesCount: 2,
        tagsCount: 2,
        perTagCounts: [
          { tag: 'ai', count: 10, unreadCount: 6 },
          { tag: 'tech', count: 115, unreadCount: 8 },
        ],
      });
    });
  });

  describe('getUnreadCounts', () => {
    it('returns one row per subscription, zero when the source has no articles', async () => {
      subscriptionRepository.find.mockResolvedValueOnce([
        { id: 'sub-1', source: { id: 'src-1' } },
        { id: 'sub-2', source: { id: 'src-2' } },
      ]);
      const artQb: any = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest
          .fn()
          .mockResolvedValue([
            { sourceId: 'src-1', totalCount: '10', unreadCount: '6' },
          ]),
      };
      articleRepository.createQueryBuilder.mockReturnValue(artQb);

      await expect(service.getUnreadCounts('user-1')).resolves.toEqual([
        { subscriptionId: 'sub-1', sourceId: 'src-1', unreadCount: 6 },
        { subscriptionId: 'sub-2', sourceId: 'src-2', unreadCount: 0 },
      ]);
    });

    it('returns an empty list for a user without subscriptions', async () => {
      await expect(service.getUnreadCounts('user-1')).resolves.toEqual([]);
      expect(articleRepository.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  describe('article state sync (read / save / feedback)', () => {
    it('answers 404 and writes nothing when the user does not follow the source of the article', async () => {
      subscriptionRepository.existsBy.mockResolvedValue(false);

      await expect(
        service.setArticleRead('user-1', 'art-1', true),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.setArticleSaved('user-1', 'art-1', true),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.setArticleFeedback('user-1', 'art-1', ArticleFeedback.RELEVANT),
      ).rejects.toThrow(NotFoundException);

      expect(subscriptionRepository.existsBy).toHaveBeenCalledWith({
        user: { id: 'user-1' },
        source: { articles: { id: 'art-1' } },
      });
      expect(userArticleStateRepository.upsert).not.toHaveBeenCalled();
    });

    it('upserts only the changed flag, so concurrent changes to the others survive', async () => {
      const key = { user: { id: 'user-1' }, article: { id: 'art-1' } };
      userArticleStateRepository.findOneByOrFail.mockResolvedValue({
        isRead: true,
        isSaved: true,
        feedback: null,
      });

      const res = await service.setArticleRead('user-1', 'art-1', true);
      expect(res).toEqual(
        expect.objectContaining({
          articleId: 'art-1',
          isRead: true,
          isSaved: true,
          feedback: null,
        }),
      );
      expect(userArticleStateRepository.upsert).toHaveBeenLastCalledWith(
        { ...key, isRead: true },
        ['user', 'article'],
      );

      await service.setArticleFeedback('user-1', 'art-1', null);
      expect(userArticleStateRepository.upsert).toHaveBeenLastCalledWith(
        { ...key, feedback: null },
        ['user', 'article'],
      );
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
          source: {
            id: 'src-1',
            name: 'Src',
            isPrivate: false,
            selectors: { script: 'secretScript' },
            apiConfig: { body: 'secretBody' },
          },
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
      expect(res.data[0].source).toMatchObject({ id: 'src-1', name: 'Src' });
      expect(JSON.stringify(res)).not.toMatch(/selectors|apiConfig|secret/);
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

  describe('discoverFeeds', () => {
    // A public literal address needs no DNS; fetch itself is stubbed.
    const publicUrl = 'http://93.184.216.34/';

    afterEach(() => jest.restoreAllMocks());

    it('rejects a private address with BadRequestException', async () => {
      await expect(
        service.discoverFeeds('http://192.168.0.10/'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a redirect to a private address without following it', async () => {
      const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/' },
        }),
      );

      await expect(service.discoverFeeds(publicUrl)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('turns an unreachable page into BadGatewayException', async () => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new TypeError('fetch failed'));

      await expect(service.discoverFeeds(publicUrl)).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('gives up on a server that never finishes its answer', async () => {
      const server = createServer((_req, res) => {
        res.write('<html>');
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const { port } = server.address() as AddressInfo;
      const realTimeout = AbortSignal.timeout.bind(AbortSignal);
      const timeoutSpy = jest
        .spyOn(AbortSignal, 'timeout')
        .mockImplementation(() => realTimeout(100));
      process.env.SSRF_ALLOWED_HOSTS = '127.0.0.1';
      try {
        await expect(
          service.discoverFeeds(`http://127.0.0.1:${port}/`),
        ).rejects.toBeInstanceOf(BadGatewayException);
        expect(timeoutSpy.mock.calls[0][0]).toBeLessThanOrEqual(10_000);
      } finally {
        delete process.env.SSRF_ALLOWED_HOSTS;
        server.closeAllConnections();
        server.close();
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
