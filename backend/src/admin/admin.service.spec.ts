import { getQueueToken } from '@nestjs/bullmq';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Article } from '../feeds/entities/article.entity';
import { Source } from '../feeds/entities/source.entity';
import { AdminService } from './admin.service';

describe('AdminService', () => {
  let service: AdminService;
  let dataSource: any;
  let sourceRepository: any;
  let articleRepository: any;
  let redisClient: any;
  let scraperQueue: any;
  let webhooksQueue: any;
  let intelligenceQueue: any;

  beforeEach(async () => {
    dataSource = { query: jest.fn().mockResolvedValue([{ 1: 1 }]) };
    sourceRepository = {
      count: jest.fn().mockResolvedValue(10),
      delete: jest.fn().mockResolvedValue({ affected: 2 }),
      createQueryBuilder: jest.fn(),
    };
    articleRepository = {
      count: jest.fn().mockResolvedValue(250),
    };
    redisClient = {
      ping: jest.fn().mockResolvedValue('PONG'),
      quit: jest.fn().mockResolvedValue('OK'),
    };
    scraperQueue = {
      getJobCounts: jest.fn().mockResolvedValue({
        waiting: 1,
        active: 0,
        completed: 5,
        failed: 0,
        delayed: 2,
      }),
      add: jest.fn().mockResolvedValue({ id: 'j1' }),
    };
    webhooksQueue = {
      getJobCounts: jest.fn().mockResolvedValue({
        waiting: 0,
        active: 0,
        completed: 3,
        failed: 1,
        delayed: 0,
      }),
    };
    intelligenceQueue = {
      getJobCounts: jest.fn().mockResolvedValue({
        waiting: 2,
        active: 1,
        completed: 9,
        failed: 0,
        delayed: 0,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: DataSource, useValue: dataSource },
        { provide: getRepositoryToken(Source), useValue: sourceRepository },
        { provide: getRepositoryToken(Article), useValue: articleRepository },
        { provide: 'ADMIN_REDIS_CLIENT', useValue: redisClient },
        { provide: getQueueToken('scraper'), useValue: scraperQueue },
        { provide: getQueueToken('webhooks'), useValue: webhooksQueue },
        { provide: getQueueToken('intelligence'), useValue: intelligenceQueue },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
  });

  afterEach(() => jest.clearAllMocks());

  it('returns DB latency, Redis status, queue counts, dormant/active counts, and recent logs', async () => {
    const activeQb: any = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getRawOne: jest.fn().mockResolvedValue({ cnt: '7' }),
    };
    const dormantQb: any = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(3),
    };
    const logsQb: any = {
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        {
          name: 'TechFeed',
          url: 'https://tech.example/rss',
          lastFetchAt: new Date('2026-01-01T00:00:00Z'),
          consecutiveMisses: 0,
        },
        {
          id: 'src-private',
          name: 'My bank',
          url: 'https://private.example/rss?token=s3cret',
          isPrivate: true,
          lastError:
            'Feed https://private.example/rss?token=s3cret responded 401',
          lastErrorAt: new Date('2026-01-01T00:00:00Z'),
        },
        {
          id: 'src-private-ok',
          name: 'My bank',
          isPrivate: true,
          lastFetchAt: new Date('2026-01-01T00:00:00Z'),
        },
      ]),
    };

    sourceRepository.createQueryBuilder
      .mockReturnValueOnce(activeQb)
      .mockReturnValueOnce(dormantQb)
      .mockReturnValueOnce(logsQb);

    const overview = await service.getOverview();

    expect(overview.db.status).toBe('up');
    expect(overview.db.latencyMs).toBeGreaterThanOrEqual(0);
    expect(overview.redis.status).toBe('up');
    expect(overview.totalArticles).toBe(250);
    expect(overview.totalSources).toBe(10);
    expect(overview.activeSourcesCount).toBe(7);
    expect(overview.dormantSourcesCount).toBe(3);
    expect(overview.queues.scraper.completed).toBe(5);
    expect(overview.queues.webhooks.failed).toBe(1);
    expect(overview.queues.intelligence.waiting).toBe(2);
    expect(overview.recentLogs[0]).toContain('TechFeed');
    expect(overview.recentLogs[1]).toContain(
      'ERROR source=private:src-private',
    );
    expect(overview.recentLogs.join()).not.toMatch(/s3cret|My bank/);
  });

  it('fetchAllActiveSources enqueues only sources with active (non-paused) subscriptions', async () => {
    const qb: any = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      distinct: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        { id: 'src-1', url: 'https://a.example/rss' },
        { id: 'src-2', url: 'https://b.example/rss' },
      ]),
    };
    sourceRepository.createQueryBuilder.mockReturnValueOnce(qb);

    const result = await service.fetchAllActiveSources();

    expect(qb.where).toHaveBeenCalledWith('subscription.isPaused = :isPaused', {
      isPaused: false,
    });
    expect(scraperQueue.add).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ queuedCount: 2 });
  });

  it('pruneDormantSources deletes only public sources with 0 subscribers', async () => {
    const qb: any = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([{ id: 'd-1' }, { id: 'd-2' }]),
    };
    sourceRepository.createQueryBuilder.mockReturnValueOnce(qb);

    const result = await service.pruneDormantSources();

    expect(qb.where).toHaveBeenCalledWith('source.isPrivate = :isPrivate', {
      isPrivate: false,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('subscription.id IS NULL');
    expect(sourceRepository.delete).toHaveBeenCalledWith(['d-1', 'd-2']);
    expect(result).toEqual({ deletedCount: 2 });
  });

  describe('getFailingSources', () => {
    const secretUrl = 'https://private.example/rss?token=s3cret';
    const failing = (overrides: Partial<Source>) => ({
      id: 'src-1',
      name: 'TechFeed',
      url: 'https://tech.example/rss',
      type: 'RSS',
      isPrivate: false,
      lastError: 'Feed https://tech.example/rss responded 500',
      lastErrorAt: new Date('2026-01-01T00:00:00Z'),
      consecutiveMisses: 2,
      nextFetchAt: new Date('2026-01-02T00:00:00Z'),
      ...overrides,
    });
    const mockRows = (entities: unknown[], raw: unknown[]) => {
      const qb: any = {
        getRawAndEntities: jest.fn().mockResolvedValue({ entities, raw }),
      };
      for (const method of [
        'select',
        'addSelect',
        'leftJoin',
        'where',
        'groupBy',
        'orderBy',
        'limit',
      ]) {
        qb[method] = jest.fn().mockReturnThis();
      }
      sourceRepository.createQueryBuilder.mockReturnValueOnce(qb);
      return qb;
    };

    it('returns only the fields the page needs, never selectors or apiConfig', async () => {
      const qb = mockRows(
        [
          failing({
            selectors: { script: 'steal()' },
            apiConfig: { headers: 'encrypted' },
          }),
        ],
        [{ subscriberCount: '4' }],
      );

      await expect(service.getFailingSources()).resolves.toEqual([
        {
          ...failing({}),
          subscriberCount: 4,
        },
      ]);
      const selected = qb.select.mock.calls.flat(2);
      expect(selected).not.toContain('source.selectors');
      expect(selected).not.toContain('source.apiConfig');
      expect(qb.limit).toHaveBeenCalledWith(50);
    });

    it('hides the name, URL and error text of a private source', async () => {
      mockRows(
        [
          failing({
            name: 'My bank',
            url: secretUrl,
            isPrivate: true,
            lastError: `Feed ${secretUrl} responded 401`,
          }),
        ],
        [{ subscriberCount: '1' }],
      );

      const [source] = await service.getFailingSources();

      expect(source).toMatchObject({
        id: 'src-1',
        isPrivate: true,
        name: null,
        url: null,
        lastError: null,
        consecutiveMisses: 2,
      });
      expect(JSON.stringify(source)).not.toMatch(/s3cret|My bank/);
    });
  });
});
