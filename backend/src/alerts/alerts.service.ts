import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource, In, ObjectLiteral, Repository } from 'typeorm';
import { Article } from '../feeds/entities/article.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import { Webhook } from '../webhooks/entities/webhook.entity';
import {
  CreateAlertRuleDto,
  TestAlertRuleDto,
  UpdateAlertRuleDto,
} from './dto/alerts.dto';
import { AlertRule } from './entities/alert-rule.entity';
import {
  AlertCondition,
  AlertEvaluationTarget,
  AlertMatchMode,
  AlertScopeType,
  evaluateRuleConditions,
} from './rule-evaluator';
import { validateRegexPattern } from './safe-regex';

export interface ArticleAlertContext {
  sourceId?: string;
  sourceName?: string;
  tags?: string[];
  customFeedIds?: string[];
}

export interface WatchlistAlertContext {
  monitorId: string;
  title: string;
  url: string;
  diffText: string;
  diffNumber: number | null;
}

export interface CreateNotificationPayload {
  kind: 'FEED' | 'RULE' | 'PAGE_DIFF' | 'TRENDING' | 'DIGEST' | 'NOTICE';
  title: string;
  body?: string | null;
  url?: string | null;
  sourceName?: string | null;
}

const DRY_RUN_ARTICLE_LIMIT = 200;
const DRY_RUN_SAMPLE_LIMIT = 10;

export function findOptionalRepository<T extends ObjectLiteral>(
  dataSource: DataSource | undefined,
  entityName: string,
  tableName: string,
): Repository<T> | null {
  if (!dataSource?.entityMetadatas) return null;
  const meta = dataSource.entityMetadatas.find(
    (m) => m.name === entityName || m.tableName === tableName,
  );
  if (!meta) return null;
  return dataSource.getRepository<T>(meta.target);
}

@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);

  constructor(
    @InjectRepository(AlertRule)
    private readonly alertRuleRepository: Repository<AlertRule>,
    @Optional()
    @InjectRepository(Article)
    private readonly articleRepository?: Repository<Article>,
    @Optional()
    @InjectRepository(Subscription)
    private readonly subscriptionRepository?: Repository<Subscription>,
    @Optional()
    @InjectRepository(Webhook)
    private readonly webhookRepository?: Repository<Webhook>,
    @Optional()
    @InjectQueue('webhooks')
    private readonly webhooksQueue?: Queue,
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  private validateConditions(conditions: AlertCondition[]): void {
    for (const condition of conditions) {
      if (
        condition.operator === 'regex' ||
        condition.operator === 'not_regex'
      ) {
        const res = validateRegexPattern(condition.value);
        if (!res.valid) {
          throw new BadRequestException(
            `Invalid regex "${condition.value}": ${res.reason}`,
          );
        }
      }
    }
  }

  async findAll(userId: string): Promise<AlertRule[]> {
    return this.alertRuleRepository.find({
      where: { user: { id: userId } },
      order: { createdAt: 'DESC' },
    });
  }

  async create(userId: string, dto: CreateAlertRuleDto): Promise<AlertRule> {
    this.validateConditions(dto.conditions);

    const rule = new AlertRule();
    rule.user = { id: userId } as any;
    rule.name = dto.name.trim();
    rule.isActive = dto.isActive ?? true;
    rule.scopeType = dto.scopeType ?? 'ALL';
    rule.scopeValue = dto.scopeValue?.trim() || null;
    rule.matchMode = dto.matchMode ?? 'ALL';
    rule.conditions = dto.conditions;
    rule.notifyInApp = dto.notifyInApp ?? true;
    rule.webhookIds = dto.webhookIds ?? [];
    rule.matchCount = 0;
    rule.lastMatchedAt = null;

    return this.alertRuleRepository.save(rule);
  }

  async update(
    userId: string,
    ruleId: string,
    dto: UpdateAlertRuleDto,
  ): Promise<AlertRule> {
    const rule = await this.alertRuleRepository.findOne({
      where: { id: ruleId, user: { id: userId } as any },
    });
    if (!rule) {
      throw new NotFoundException('Alert rule not found');
    }

    if (dto.conditions) {
      this.validateConditions(dto.conditions);
      rule.conditions = dto.conditions;
    }
    if (dto.name !== undefined) rule.name = dto.name.trim();
    if (dto.isActive !== undefined) rule.isActive = dto.isActive;
    if (dto.scopeType !== undefined) rule.scopeType = dto.scopeType;
    if (dto.scopeValue !== undefined) {
      rule.scopeValue = dto.scopeValue ? dto.scopeValue.trim() : null;
    }
    if (dto.matchMode !== undefined) rule.matchMode = dto.matchMode;
    if (dto.notifyInApp !== undefined) rule.notifyInApp = dto.notifyInApp;
    if (dto.webhookIds !== undefined) rule.webhookIds = dto.webhookIds;

    return this.alertRuleRepository.save(rule);
  }

  async remove(userId: string, ruleId: string): Promise<{ deleted: boolean }> {
    const result = await this.alertRuleRepository.delete({
      id: ruleId,
      user: { id: userId } as any,
    });
    if (!result.affected) {
      throw new NotFoundException('Alert rule not found');
    }
    return { deleted: true };
  }

  async testRule(userId: string, dto: TestAlertRuleDto) {
    this.validateConditions(dto.conditions);

    const scopeType: AlertScopeType = dto.scopeType ?? 'ALL';
    const scopeValue = dto.scopeValue?.trim() || null;
    const matchMode: AlertMatchMode = dto.matchMode ?? 'ALL';

    if (scopeType === 'WATCHLIST') {
      return this.dryRunWatchlist(
        userId,
        scopeValue,
        matchMode,
        dto.conditions,
      );
    }

    if (!this.subscriptionRepository || !this.articleRepository) {
      return {
        matchCount: 0,
        evaluatedCount: 0,
        sampleMatches: [],
        samples: [],
      };
    }

    const subscriptions = await this.subscriptionRepository.find({
      where: { user: { id: userId } },
      relations: { source: true },
    });

    const filteredSubs = await this.filterSubscriptionsByScope(
      userId,
      subscriptions,
      scopeType,
      scopeValue,
    );
    const sourceIds = [
      ...new Set(filteredSubs.map((s) => s.source?.id).filter(Boolean)),
    ] as string[];

    if (sourceIds.length === 0) {
      return {
        matchCount: 0,
        evaluatedCount: 0,
        sampleMatches: [],
        samples: [],
      };
    }

    const articles = await this.articleRepository
      .createQueryBuilder('article')
      .leftJoinAndSelect('article.source', 'source')
      .where('source.id IN (:...sourceIds)', { sourceIds })
      .orderBy('article.publishedAt', 'DESC')
      .take(DRY_RUN_ARTICLE_LIMIT)
      .getMany();

    const matched: Article[] = [];
    for (const article of articles) {
      const target: AlertEvaluationTarget = {
        title: article.title,
        content: article.content,
        url: article.url,
      };
      if (evaluateRuleConditions(matchMode, dto.conditions, target)) {
        matched.push(article);
      }
    }

    const sampleMatches = matched.slice(0, DRY_RUN_SAMPLE_LIMIT).map((a) => ({
      id: a.id,
      title: a.title,
      url: a.url,
      publishedAt: a.publishedAt,
      sourceName: a.source?.name ?? null,
    }));

    return {
      matchCount: matched.length,
      evaluatedCount: articles.length,
      sampleMatches,
      samples: sampleMatches,
    };
  }

  private async dryRunWatchlist(
    userId: string,
    scopeValue: string | null,
    matchMode: AlertMatchMode,
    conditions: AlertCondition[],
  ) {
    const monitorRepo = findOptionalRepository<any>(
      this.dataSource,
      'PageMonitor',
      'page_monitor',
    );
    if (!monitorRepo) {
      return {
        matchCount: 0,
        evaluatedCount: 0,
        sampleMatches: [],
        samples: [],
      };
    }
    const where: any = { user: { id: userId } };
    if (scopeValue) where.id = scopeValue;
    const monitors = await monitorRepo.find({
      where,
      take: DRY_RUN_ARTICLE_LIMIT,
    });

    const matched: any[] = [];
    for (const m of monitors) {
      const numVal = Number(m.lastText);
      const target: AlertEvaluationTarget = {
        title: m.title,
        content: m.lastText ?? '',
        url: m.url,
        diffText: m.lastText ?? '',
        diffNumber: Number.isFinite(numVal) ? numVal : null,
      };
      if (evaluateRuleConditions(matchMode, conditions, target)) {
        matched.push(m);
      }
    }

    const sampleMatches = matched.slice(0, DRY_RUN_SAMPLE_LIMIT).map((m) => ({
      id: m.id,
      title: m.title,
      url: m.url,
      publishedAt: m.lastChangedAt ?? m.lastCheckedAt ?? null,
      sourceName: 'Watchlist',
    }));

    return {
      matchCount: matched.length,
      evaluatedCount: monitors.length,
      sampleMatches,
      samples: sampleMatches,
    };
  }

  private async filterSubscriptionsByScope(
    userId: string,
    subscriptions: Subscription[],
    scopeType: AlertScopeType,
    scopeValue: string | null,
  ): Promise<Subscription[]> {
    if (scopeType === 'ALL' || !scopeValue) return subscriptions;
    if (scopeType === 'SOURCE') {
      return subscriptions.filter((s) => s.source?.id === scopeValue);
    }
    if (scopeType === 'TAG') {
      return subscriptions.filter((s) => s.tags?.includes(scopeValue));
    }
    if (scopeType === 'CUSTOM_FEED') {
      const customFeedRepo = findOptionalRepository<any>(
        this.dataSource,
        'CustomFeed',
        'custom_feed',
      );
      if (!customFeedRepo) return [];
      const feed = await customFeedRepo.findOne({
        where: { id: scopeValue, user: { id: userId } },
      });
      if (!feed) return [];
      const subIdSet = new Set<string>(feed.subscriptionIds ?? []);
      const tagSet = new Set<string>(feed.tags ?? []);
      if (subIdSet.size === 0 && tagSet.size === 0) return subscriptions;

      return subscriptions.filter((sub) => {
        const matchesSub = subIdSet.size > 0 && subIdSet.has(sub.id);
        const matchesTag =
          tagSet.size > 0 && (sub.tags ?? []).some((t) => tagSet.has(t));
        if (feed.matchMode === 'ALL') {
          return (
            (subIdSet.size === 0 || matchesSub) &&
            (tagSet.size === 0 || matchesTag)
          );
        }
        return matchesSub || matchesTag;
      });
    }
    return subscriptions;
  }

  async evaluateForArticle(
    userId: string,
    article: Pick<Article, 'id' | 'title' | 'content' | 'url'>,
    context: ArticleAlertContext,
  ): Promise<AlertRule[]> {
    const rules = await this.alertRuleRepository.find({
      where: { user: { id: userId } as any, isActive: true },
    });
    if (rules.length === 0) return [];

    const target: AlertEvaluationTarget = {
      title: article.title,
      content: article.content,
      url: article.url,
    };

    const matched: AlertRule[] = [];
    for (const rule of rules) {
      if (!this.articleMatchesScope(rule, context)) continue;
      if (!evaluateRuleConditions(rule.matchMode, rule.conditions, target)) {
        continue;
      }

      matched.push(rule);
      await this.recordRuleMatch(
        userId,
        rule,
        {
          kind: 'RULE',
          title: `Alert "${rule.name}": ${article.title}`,
          body: article.content?.slice(0, 280) || null,
          url: article.url,
          sourceName: context.sourceName ?? null,
        },
        {
          event: 'alert_rule_matched',
          rule: { id: rule.id, name: rule.name },
          article: {
            id: article.id,
            title: article.title,
            url: article.url,
          },
          feed: { name: context.sourceName ?? null },
        },
      );
    }

    return matched;
  }

  async evaluateForWatchlistDiff(
    userId: string,
    ctx: WatchlistAlertContext,
  ): Promise<AlertRule[]> {
    const rules = await this.alertRuleRepository.find({
      where: { user: { id: userId } as any, isActive: true },
    });
    if (rules.length === 0) return [];

    const target: AlertEvaluationTarget = {
      title: ctx.title,
      content: ctx.diffText,
      url: ctx.url,
      diffText: ctx.diffText,
      diffNumber: ctx.diffNumber,
    };

    const matched: AlertRule[] = [];
    for (const rule of rules) {
      const isWatchlistScope =
        rule.scopeType === 'WATCHLIST' &&
        (!rule.scopeValue || rule.scopeValue === ctx.monitorId);
      const isGlobalDiffRule =
        rule.scopeType === 'ALL' &&
        rule.conditions?.some(
          (c) => c.field === 'diff_text' || c.field === 'diff_number',
        );
      if (!isWatchlistScope && !isGlobalDiffRule) continue;

      if (!evaluateRuleConditions(rule.matchMode, rule.conditions, target)) {
        continue;
      }

      matched.push(rule);
      await this.recordRuleMatch(
        userId,
        rule,
        {
          kind: 'RULE',
          title: `Alert "${rule.name}": ${ctx.title}`,
          body: ctx.diffText.slice(0, 280),
          url: ctx.url,
          sourceName: 'Watchlist',
        },
        {
          event: 'watchlist_alert_matched',
          rule: { id: rule.id, name: rule.name },
          monitor: { id: ctx.monitorId, title: ctx.title, url: ctx.url },
          diffText: ctx.diffText.slice(0, 1000),
          diffNumber: ctx.diffNumber,
        },
      );
    }

    return matched;
  }

  private articleMatchesScope(
    rule: AlertRule,
    context: ArticleAlertContext,
  ): boolean {
    switch (rule.scopeType) {
      case 'ALL':
        return true;
      case 'SOURCE':
        return Boolean(rule.scopeValue && context.sourceId === rule.scopeValue);
      case 'TAG':
        return Boolean(
          rule.scopeValue && context.tags?.includes(rule.scopeValue),
        );
      case 'CUSTOM_FEED':
        return Boolean(
          rule.scopeValue && context.customFeedIds?.includes(rule.scopeValue),
        );
      case 'WATCHLIST':
      default:
        return false;
    }
  }

  private async recordRuleMatch(
    userId: string,
    rule: AlertRule,
    notification: CreateNotificationPayload,
    webhookPayload: Record<string, any>,
  ): Promise<void> {
    const now = new Date();
    rule.matchCount = (rule.matchCount ?? 0) + 1;
    rule.lastMatchedAt = now;
    await this.alertRuleRepository.update(rule.id, {
      matchCount: rule.matchCount,
      lastMatchedAt: now,
    });

    if (rule.notifyInApp) {
      await this.createNotification(userId, notification);
    }

    if (
      rule.webhookIds?.length &&
      this.webhookRepository &&
      this.webhooksQueue
    ) {
      const webhooks = await this.webhookRepository.find({
        where: {
          id: In(rule.webhookIds),
          user: { id: userId } as any,
          isActive: true,
        },
      });
      for (const webhook of webhooks) {
        await this.webhooksQueue.add('dispatch', {
          webhookId: webhook.id,
          targetUrl: webhook.url,
          secret: webhook.secret,
          payload: webhookPayload,
        });
      }
    }
  }

  async createNotification(
    userId: string,
    payload: CreateNotificationPayload,
  ): Promise<void> {
    const notificationRepo = findOptionalRepository<any>(
      this.dataSource,
      'Notification',
      'notification',
    );
    if (!notificationRepo) return;

    try {
      await notificationRepo.save({
        user: { id: userId },
        kind: payload.kind,
        title: payload.title.slice(0, 512),
        body: payload.body ?? null,
        url: payload.url ? payload.url.slice(0, 2048) : null,
        sourceName: payload.sourceName
          ? payload.sourceName.slice(0, 255)
          : null,
        isRead: false,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to create notification for user ${userId}: ${(err as Error).message}`,
      );
    }
  }
}
