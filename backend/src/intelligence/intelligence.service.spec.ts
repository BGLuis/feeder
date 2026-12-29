import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Article } from '../feeds/entities/article.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import { UserArticleState } from '../feeds/entities/user-article-state.entity';
import { StoryCluster } from './entities/story-cluster.entity';
import { TrendingTopic } from './entities/trending-topic.entity';
import { IntelligenceService } from './intelligence.service';

describe('IntelligenceService', () => {
  let service: IntelligenceService;
  let articleRepo: any;
  let stateRepo: any;
  let subscriptionRepo: any;
  let clusterRepo: any;
  let trendingRepo: any;

  const makeQb = (result: any[] = []) => ({
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(result),
  });

  beforeEach(async () => {
    articleRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((a) => Promise.resolve(a)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn().mockReturnValue(makeQb([])),
    };
    stateRepo = {
      save: jest.fn().mockImplementation((s) => Promise.resolve(s)),
      createQueryBuilder: jest.fn().mockReturnValue(makeQb([])),
    };
    subscriptionRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    clusterRepo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((data) => ({ ...data })),
      save: jest.fn().mockImplementation((c) => Promise.resolve(c)),
    };
    trendingRepo = {
      find: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ affected: 0 }),
      create: jest.fn().mockImplementation((data) => ({ ...data })),
      save: jest.fn().mockImplementation((items) => Promise.resolve(items)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IntelligenceService,
        { provide: getRepositoryToken(Article), useValue: articleRepo },
        { provide: getRepositoryToken(UserArticleState), useValue: stateRepo },
        {
          provide: getRepositoryToken(Subscription),
          useValue: subscriptionRepo,
        },
        { provide: getRepositoryToken(StoryCluster), useValue: clusterRepo },
        { provide: getRepositoryToken(TrendingTopic), useValue: trendingRepo },
      ],
    }).compile();

    service = module.get<IntelligenceService>(IntelligenceService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('processArticle', () => {
    it('computes simhash, extractiveSummary, autoTags, entities and clusters matching articles', async () => {
      const now = new Date('2026-10-10T10:00:00Z');
      const incoming = {
        id: 'art-new',
        title: 'OpenAI announces GPT-6 reasoning model in San Francisco',
        content:
          '<p>OpenAI unveiled GPT-6 today in San Francisco with faster inference and lower API pricing. ' +
          'Sam Altman said developers will gain access to improved reasoning benchmarks across coding tasks. ' +
          'Enterprise partners praised the latency reductions during early trials.</p>',
        publishedAt: now,
        kind: 'ARTICLE',
        source: { id: 'src-2', name: 'The Verge', isPrivate: false },
      };

      const candidate = {
        id: 'art-1',
        title: 'OpenAI launches GPT-6 reasoning model in San Francisco',
        content:
          'OpenAI unveiled GPT-6 today in San Francisco with faster inference and lower API pricing for developers.',
        publishedAt: new Date(now.getTime() - 2 * 3_600_000),
        kind: 'ARTICLE',
        clusterId: null,
        source: { id: 'src-1', name: 'TechCrunch', isPrivate: false },
      };

      articleRepo.findOne.mockResolvedValueOnce(incoming);
      articleRepo.createQueryBuilder
        .mockReturnValueOnce(makeQb([candidate]))
        .mockReturnValueOnce(makeQb([candidate]));
      clusterRepo.findOne.mockResolvedValueOnce(null);

      const processed = await service.processArticle('art-new');

      expect(processed).not.toBeNull();
      expect(processed!.simhash).toMatch(/^[0-9a-f]{16}$/);
      expect(processed!.extractiveSummary?.length).toBeGreaterThanOrEqual(2);
      expect(processed!.autoTags?.length).toBeGreaterThanOrEqual(2);
      expect(processed!.entities).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ label: 'ORG', text: 'OpenAI' }),
        ]),
      );
      expect(processed!.clusterId).toBeTruthy();
      expect(articleRepo.update).toHaveBeenCalledWith('art-1', {
        clusterId: processed!.clusterId,
      });
      expect(clusterRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: processed!.clusterId,
          articleCount: 2,
          sourceNames: expect.arrayContaining(['TechCrunch', 'The Verge']),
        }),
      );
      expect(articleRepo.save).toHaveBeenCalled();
    });

    it('skips NOTICE and DIGEST synthetic articles without summarizing or clustering', async () => {
      articleRepo.findOne.mockResolvedValueOnce({
        id: 'art-notice',
        title: 'New updates detected on Example',
        kind: 'NOTICE',
      });

      const res = await service.processArticle('art-notice');
      expect(res?.kind).toBe('NOTICE');
      expect(articleRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('getCluster', () => {
    it('throws NotFoundException when cluster does not exist', async () => {
      clusterRepo.findOne.mockResolvedValueOnce(null);
      await expect(
        service.getCluster('u1', '123e4567-e89b-12d3-a456-426614174000'),
      ).rejects.toThrow(NotFoundException);
    });

    it('returns distinct-source articles and hides unsubscribed private feeds', async () => {
      const clusterId = '123e4567-e89b-12d3-a456-426614174000';
      clusterRepo.findOne.mockResolvedValueOnce({
        id: clusterId,
        representativeArticleId: 'a1',
        topicLabel: 'GPT-6 Launch',
        articleCount: 3,
        sourceNames: ['TechCrunch', 'The Verge', 'PrivateFeed'],
      });
      articleRepo.createQueryBuilder.mockReturnValueOnce(
        makeQb([
          {
            id: 'a1',
            title: 'Short',
            content: 'Short',
            source: { id: 's1', name: 'TechCrunch', isPrivate: false },
          },
          {
            id: 'a1-dup',
            title: 'Longer from same source',
            content: 'Much longer body text from the same source',
            source: { id: 's1', name: 'TechCrunch', isPrivate: false },
          },
          {
            id: 'a2',
            title: 'Verge article',
            content: 'Verge coverage',
            source: {
              id: 's2',
              name: 'The Verge',
              isPrivate: false,
              selectors: { script: 'secretScript' },
              apiConfig: { body: 'secretBody' },
            },
          },
          {
            id: 'a3-priv',
            title: 'Other user private article',
            content: 'Secret',
            source: { id: 's3', name: 'PrivateFeed', isPrivate: true },
          },
        ]),
      );
      subscriptionRepo.find.mockResolvedValueOnce([]);

      const result = await service.getCluster('u1', clusterId);
      expect(result.articles).toHaveLength(2);
      expect(result.articles.map((a) => a.id)).toEqual(['a1-dup', 'a2']);
      expect(result.sourceNames).toEqual(['TechCrunch', 'The Verge']);
      expect(result.articles[1].source.name).toBe('The Verge');
      expect(JSON.stringify(result)).not.toMatch(/selectors|apiConfig|secret/);
    });
  });

  describe('refreshTrendingTopics & getTrending', () => {
    it('detects bursts across >= 3 distinct public sources and persists TrendingTopic rows', async () => {
      const now = new Date('2026-10-15T12:00:00Z');
      const articles = [1, 2, 3, 4].map((i) => ({
        id: `a-${i}`,
        title: 'Superconductor breakthrough verified by labs',
        autoTags: ['superconductor'],
        publishedAt: new Date(now.getTime() - i * 3_600_000),
        source: { id: `src-${i}`, name: `Source ${i}`, isPrivate: false },
      }));

      articleRepo.createQueryBuilder.mockReturnValueOnce(makeQb(articles));

      const topics = await service.refreshTrendingTopics(24, now);
      expect(trendingRepo.update).toHaveBeenCalledWith(
        { isActive: true },
        { isActive: false },
      );
      expect(topics.some((t) => t.term === 'superconductor')).toBe(true);
    });
  });

  describe('per-user classifier (status, reset, scoreArticlesForUser)', () => {
    it('trains on UserArticleState feedback, scores articles, and resets cleanly', async () => {
      const labeledStates = [
        {
          feedback: 'RELEVANT',
          updatedAt: new Date('2026-10-10T10:00:00Z'),
          article: {
            id: 'r1',
            title: 'PostgreSQL 18 query optimizer deep dive',
            autoTags: ['postgresql'],
            source: { id: 'src-eng', name: 'Eng Blog' },
          },
        },
        {
          feedback: 'CLICKBAIT',
          updatedAt: new Date('2026-10-10T10:05:00Z'),
          article: {
            id: 'c1',
            title: '10 SHOCKING tricks they hid from you?!',
            autoTags: ['viral'],
            source: { id: 'src-bait', name: 'Viral News' },
          },
        },
      ];

      stateRepo.createQueryBuilder.mockReturnValue(makeQb(labeledStates));
      subscriptionRepo.find.mockResolvedValue([
        { source: { id: 'src-eng' }, tags: ['databases'] },
      ]);

      const status = await service.getModelStatus('u1');
      expect(status).toEqual({
        relevantCount: 1,
        clickbaitCount: 1,
        isActive: true,
      });

      const scored = await service.scoreArticlesForUser('u1', [
        {
          id: 'test-rel',
          title: 'PostgreSQL query benchmarks',
          source: { id: 'src-eng', name: 'Eng Blog' },
        } as any,
        {
          id: 'test-cb',
          title: 'SHOCKING secrets revealed?!',
          source: { id: 'src-bait', name: 'Viral News' },
        } as any,
      ]);

      expect(scored[0].isClickbait).toBe(false);
      expect(scored[0].relevanceScore).toBeGreaterThan(
        scored[1].relevanceScore,
      );
      expect(scored[1].isClickbait).toBe(true);

      const resetRes = await service.resetModel('u1');
      expect(resetRes).toEqual({
        success: true,
        reset: true,
        relevantCount: 0,
        clickbaitCount: 0,
        isActive: false,
      });
      expect(stateRepo.save).toHaveBeenCalled();
    });
  });
});
