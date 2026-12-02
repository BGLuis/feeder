import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Article } from '../feeds/entities/article.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import { Webhook } from '../webhooks/entities/webhook.entity';
import { AlertsService } from './alerts.service';
import { AlertRule } from './entities/alert-rule.entity';
import { extractNumericValue, evaluateRuleConditions } from './rule-evaluator';
import { safeRegexTest, validateRegexPattern } from './safe-regex';

describe('AlertsService & Rule Evaluation', () => {
  let service: AlertsService;
  let ruleRepo: any;
  let articleRepo: any;
  let subRepo: any;
  let webhookRepo: any;
  let webhooksQueue: any;
  let notificationRepo: any;
  let customFeedRepo: any;
  let dataSource: any;

  beforeEach(async () => {
    ruleRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest
        .fn()
        .mockImplementation((r) => Promise.resolve({ id: 'rule-1', ...r })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const articleQb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    articleRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(articleQb),
    };
    subRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    webhookRepo = {
      find: jest.fn().mockResolvedValue([]),
    };
    webhooksQueue = {
      add: jest.fn().mockResolvedValue({}),
    };
    notificationRepo = {
      save: jest
        .fn()
        .mockImplementation((n) => Promise.resolve({ id: 'n-1', ...n })),
    };
    customFeedRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };
    dataSource = {
      entityMetadatas: [
        {
          name: 'Notification',
          tableName: 'notification',
          target: 'Notification',
        },
        { name: 'CustomFeed', tableName: 'custom_feed', target: 'CustomFeed' },
      ],
      getRepository: jest.fn((target: string) => {
        if (target === 'Notification') return notificationRepo;
        if (target === 'CustomFeed') return customFeedRepo;
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AlertsService,
        { provide: getRepositoryToken(AlertRule), useValue: ruleRepo },
        { provide: getRepositoryToken(Article), useValue: articleRepo },
        { provide: getRepositoryToken(Subscription), useValue: subRepo },
        { provide: getRepositoryToken(Webhook), useValue: webhookRepo },
        { provide: getQueueToken('webhooks'), useValue: webhooksQueue },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get(AlertsService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('safe-regex ReDoS protection', () => {
    it('rejects nested quantifiers and backreferences', () => {
      expect(validateRegexPattern('(a+)+').valid).toBe(false);
      expect(validateRegexPattern('([a-z]+)*').valid).toBe(false);
      expect(validateRegexPattern('(foo|bar+)+').valid).toBe(false);
      expect(validateRegexPattern('(test)\\1').valid).toBe(false);
      expect(validateRegexPattern('a'.repeat(201)).valid).toBe(false);
      expect(validateRegexPattern('[unclosed').valid).toBe(false);
    });

    it('accepts safe patterns and evaluates case-insensitively', () => {
      expect(validateRegexPattern('^release\\s+v\\d+\\.\\d+$').valid).toBe(
        true,
      );
      expect(safeRegexTest('^release\\s+v\\d+\\.\\d+$', 'Release v2.1')).toBe(
        true,
      );
      expect(safeRegexTest('(a+)+', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa!')).toBe(
        false,
      );
    });

    it('throws BadRequestException when creating a rule with unsafe regex', async () => {
      await expect(
        service.create('u1', {
          name: 'Unsafe',
          conditions: [{ field: 'title', operator: 'regex', value: '(a+)+' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('compound rule evaluation (AND / OR / numeric)', () => {
    it('evaluates ALL (AND) and ANY (OR) modes properly', () => {
      const target = {
        title: 'NestJS 11.2 Security Release',
        content: 'Critical patch for HTTP adapter',
        url: 'https://nestjs.com/blog/v11',
      };

      expect(
        evaluateRuleConditions(
          'ALL',
          [
            { field: 'title', operator: 'contains', value: 'nestjs' },
            { field: 'content', operator: 'not_contains', value: 'deprecated' },
            {
              field: 'url',
              operator: 'regex',
              value: '^https://nestjs\\.com/',
            },
          ],
          target,
        ),
      ).toBe(true);

      expect(
        evaluateRuleConditions(
          'ALL',
          [
            { field: 'title', operator: 'contains', value: 'nestjs' },
            { field: 'title', operator: 'contains', value: 'angular' },
          ],
          target,
        ),
      ).toBe(false);

      expect(
        evaluateRuleConditions(
          'ANY',
          [
            { field: 'title', operator: 'contains', value: 'angular' },
            { field: 'content', operator: 'contains', value: 'patch' },
          ],
          target,
        ),
      ).toBe(true);
    });

    it('parses numbers and evaluates gt/lt on diff_number', () => {
      expect(extractNumericValue('R$ 1.299,90')).toBe(1299.9);
      expect(extractNumericValue('$89.50')).toBe(89.5);
      expect(extractNumericValue('-4.25')).toBe(-4.25);
      expect(extractNumericValue('no number')).toBeNull();

      expect(
        evaluateRuleConditions(
          'ALL',
          [{ field: 'diff_number', operator: 'lt', value: '100' }],
          { diffText: 'Price: R$ 89,90', diffNumber: 89.9 },
        ),
      ).toBe(true);

      expect(
        evaluateRuleConditions(
          'ALL',
          [{ field: 'diff_number', operator: 'gt', value: '100' }],
          { diffText: 'Price: R$ 89,90', diffNumber: 89.9 },
        ),
      ).toBe(false);
    });
  });

  describe('dry-run testRule against last 200 articles', () => {
    it('evaluates conditions across user articles and returns matchCount + samples', async () => {
      subRepo.find.mockResolvedValue([
        { id: 'sub-1', tags: ['tech'], source: { id: 'src-1', name: 'HN' } },
      ]);
      const qb = articleRepo.createQueryBuilder();
      qb.getMany.mockResolvedValue([
        {
          id: 'a1',
          title: 'Show HN: Fast Rust Parser',
          content: 'Zero-copy parser',
          url: 'https://hn.example/1',
          publishedAt: new Date(),
          source: { name: 'HN' },
        },
        {
          id: 'a2',
          title: 'Cooking Pasta',
          content: 'Boil water',
          url: 'https://hn.example/2',
          publishedAt: new Date(),
          source: { name: 'HN' },
        },
      ]);

      const res = await service.testRule('u1', {
        scopeType: 'TAG',
        scopeValue: 'tech',
        matchMode: 'ALL',
        conditions: [
          { field: 'title', operator: 'contains', value: 'rust' },
          { field: 'content', operator: 'not_regex', value: 'pasta|recipe' },
        ],
      });

      expect(qb.take).toHaveBeenCalledWith(200);
      expect(res.matchCount).toBe(1);
      expect(res.evaluatedCount).toBe(2);
      expect(res.sampleMatches).toHaveLength(1);
      expect(res.sampleMatches[0].id).toBe('a1');
      expect(res.samples).toEqual(res.sampleMatches);
    });
  });

  describe('runtime evaluation & dispatch', () => {
    it('increments matchCount, creates RULE notification, and queues linked webhooks', async () => {
      ruleRepo.find.mockResolvedValue([
        {
          id: 'r1',
          name: 'Price Drop',
          isActive: true,
          scopeType: 'WATCHLIST',
          scopeValue: 'mon-1',
          matchMode: 'ALL',
          conditions: [{ field: 'diff_number', operator: 'lt', value: '50' }],
          notifyInApp: true,
          webhookIds: ['wh-1'],
          matchCount: 2,
        },
      ]);
      webhookRepo.find.mockResolvedValue([
        {
          id: 'wh-1',
          url: 'https://hook.example/alert',
          secret: 'enc-sec',
          isActive: true,
        },
      ]);

      const matched = await service.evaluateForWatchlistDiff('u1', {
        monitorId: 'mon-1',
        title: 'SSD 1TB',
        url: 'https://shop.example/ssd',
        diffText: '45.00',
        diffNumber: 45,
      });

      expect(matched).toHaveLength(1);
      expect(ruleRepo.update).toHaveBeenCalledWith('r1', {
        matchCount: 3,
        lastMatchedAt: expect.any(Date),
      });
      expect(notificationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'RULE',
          title: expect.stringContaining('Price Drop'),
          url: 'https://shop.example/ssd',
        }),
      );
      expect(webhooksQueue.add).toHaveBeenCalledWith(
        'dispatch',
        expect.objectContaining({
          webhookId: 'wh-1',
          targetUrl: 'https://hook.example/alert',
        }),
      );
    });

    it('throws NotFoundException when updating/deleting missing rule', async () => {
      ruleRepo.findOne.mockResolvedValue(null);
      await expect(
        service.update('u1', 'missing', { name: 'X' }),
      ).rejects.toThrow(NotFoundException);

      ruleRepo.delete.mockResolvedValue({ affected: 0 });
      await expect(service.remove('u1', 'missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
