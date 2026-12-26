import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import { Repository } from 'typeorm';
import { Article, ArticleKind } from '../feeds/entities/article.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import {
  ArticleFeedback,
  UserArticleState,
} from '../feeds/entities/user-article-state.entity';
import { toSourceResponse } from '../feeds/source-response.helper';
import {
  classifyArticle,
  LabeledArticleSample,
  trainUserClassifier,
  UserClassifierModel,
} from './algorithms/classifier';
import {
  ClusterCandidate,
  computeSimHash,
  deriveTopicLabel,
  matchArticleToCluster,
  selectRepresentativeArticle,
} from './algorithms/clustering';
import { segmentSentences, summarizeTextRank } from './algorithms/textrank';
import { stripHtml } from './algorithms/text-utils';
import { detectTrendingBursts } from './algorithms/trending';
import { extractAutoTags, extractEntities } from './algorithms/yake-ner';
import { StoryCluster } from './entities/story-cluster.entity';
import { TrendingTopic } from './entities/trending-topic.entity';
import {
  IntelligenceArticle,
  IntelligenceUserArticleState,
  ModelResetResponse,
  ModelStatusResponse,
  ScoredArticle,
  StoryClusterResponse,
} from './intelligence.types';

const CLUSTER_WINDOW_HOURS = 72;
const TRENDING_LOOKBACK_DAYS = 30;
const DEFAULT_TRENDING_WINDOW_HOURS = 24;

@Injectable()
export class IntelligenceService {
  private readonly logger = new Logger(IntelligenceService.name);
  private readonly modelCache = new Map<
    string,
    { signature: string; model: UserClassifierModel }
  >();

  constructor(
    @InjectRepository(Article)
    private readonly articleRepo: Repository<Article>,
    @InjectRepository(UserArticleState)
    private readonly stateRepo: Repository<UserArticleState>,
    @InjectRepository(Subscription)
    private readonly subscriptionRepo: Repository<Subscription>,
    @InjectRepository(StoryCluster)
    private readonly clusterRepo: Repository<StoryCluster>,
    @InjectRepository(TrendingTopic)
    private readonly trendingRepo: Repository<TrendingTopic>,
  ) {}

  async processArticle(articleId: string): Promise<IntelligenceArticle | null> {
    const found = await this.articleRepo.findOne({
      where: { id: articleId },
      relations: { source: true },
    });

    if (!found) {
      this.logger.warn(`Article ${articleId} not found for intelligence job`);
      return null;
    }

    const article: IntelligenceArticle = found;

    if (
      article.kind === ArticleKind.DIGEST ||
      article.kind === ArticleKind.NOTICE
    ) {
      return article;
    }

    const cleanBody = stripHtml(article.content);
    const simhash = computeSimHash(`${article.title} ${cleanBody}`);
    const bodySentences = segmentSentences(cleanBody);
    const summarySource =
      bodySentences.length >= 2
        ? cleanBody
        : `${article.title}. ${cleanBody}`.trim();
    const extractiveSummary = summarizeTextRank(summarySource, {
      maxSentences: 3,
    });
    const autoTags = extractAutoTags(article.title, article.content, {
      maxTags: 5,
    });
    const entities = extractEntities(article.title, article.content);

    const publishedAt = article.publishedAt ?? new Date();
    const clusterId = await this.assignStoryCluster(
      article,
      simhash,
      publishedAt,
    );

    article.simhash = simhash;
    article.extractiveSummary = extractiveSummary;
    article.autoTags = autoTags;
    article.entities = entities;
    article.clusterId = clusterId;

    await this.articleRepo.save(article);
    return article;
  }

  private async assignStoryCluster(
    article: IntelligenceArticle,
    simhash: string,
    publishedAt: Date,
  ): Promise<string | null> {
    const windowMs = CLUSTER_WINDOW_HOURS * 3_600_000;
    const windowStart = new Date(publishedAt.getTime() - windowMs);
    const windowEnd = new Date(publishedAt.getTime() + windowMs);

    const rawCandidates = await this.articleRepo
      .createQueryBuilder('article')
      .leftJoinAndSelect('article.source', 'source')
      .where('article.id != :id', { id: article.id })
      .andWhere('article.publishedAt BETWEEN :windowStart AND :windowEnd', {
        windowStart,
        windowEnd,
      })
      .orderBy('article.publishedAt', 'DESC')
      .take(250)
      .getMany();

    const isPrivate = Boolean(article.source?.isPrivate);
    const filteredCandidates = rawCandidates.filter((cand) => {
      if (
        cand.kind === ArticleKind.DIGEST ||
        cand.kind === ArticleKind.NOTICE
      ) {
        return false;
      }
      // Keep private feeds isolated to their own source
      if (isPrivate) return cand.source?.id === article.source?.id;
      return !cand.source?.isPrivate;
    });

    if (filteredCandidates.length === 0) {
      return article.clusterId ?? null;
    }

    const toClusterCandidate = (a: IntelligenceArticle): ClusterCandidate => ({
      id: a.id,
      title: a.title,
      content: a.content,
      sourceId: a.source?.id ?? 'unknown',
      sourceName: a.source?.name ?? 'Unknown',
      publishedAt: a.publishedAt ?? new Date(),
      simhash: a.simhash ?? null,
      clusterId: a.clusterId ?? null,
    });

    const targetCandidate = toClusterCandidate({ ...article, simhash });
    const windowCandidates = filteredCandidates.map(toClusterCandidate);

    const match = matchArticleToCluster(targetCandidate, windowCandidates, {
      windowHours: CLUSTER_WINDOW_HOURS,
    });

    if (!match.matched || !match.matchedArticleId) {
      return article.clusterId ?? null;
    }

    const matchedCandidate = windowCandidates.find(
      (c) => c.id === match.matchedArticleId,
    );
    const clusterId =
      match.clusterId ?? article.clusterId ?? crypto.randomUUID();

    // If the matched article wasn't assigned a clusterId yet, link it now
    if (matchedCandidate && !matchedCandidate.clusterId) {
      await this.articleRepo.update(matchedCandidate.id, { clusterId });
    }

    const existingClusterArticles = await this.articleRepo
      .createQueryBuilder('article')
      .leftJoinAndSelect('article.source', 'source')
      .where('article.clusterId = :clusterId', { clusterId })
      .getMany();

    const mergedMap = new Map<string, ClusterCandidate>();
    for (const item of existingClusterArticles) {
      mergedMap.set(item.id, toClusterCandidate(item));
    }
    if (matchedCandidate) {
      mergedMap.set(matchedCandidate.id, { ...matchedCandidate, clusterId });
    }
    mergedMap.set(targetCandidate.id, { ...targetCandidate, clusterId });

    const clusterMembers = [...mergedMap.values()];
    const representative = selectRepresentativeArticle(clusterMembers);
    const topicLabel = deriveTopicLabel(clusterMembers);
    const sourceNames = [
      ...new Set(clusterMembers.map((m) => m.sourceName).filter(Boolean)),
    ];
    const times = clusterMembers.map((m) => m.publishedAt.getTime());

    let cluster = await this.clusterRepo.findOne({ where: { id: clusterId } });
    if (!cluster) {
      cluster = this.clusterRepo.create({
        id: clusterId,
        representativeArticleId: representative.id,
        topicLabel,
        articleCount: clusterMembers.length,
        sourceNames,
        firstPublishedAt: new Date(Math.min(...times)),
        lastPublishedAt: new Date(Math.max(...times)),
      });
    } else {
      cluster.representativeArticleId = representative.id;
      cluster.topicLabel = topicLabel;
      cluster.articleCount = clusterMembers.length;
      cluster.sourceNames = sourceNames;
      cluster.firstPublishedAt = new Date(Math.min(...times));
      cluster.lastPublishedAt = new Date(Math.max(...times));
    }

    await this.clusterRepo.save(cluster);
    return clusterId;
  }

  @Cron('0,30 * * * *')
  async scheduledTrendingRefresh(): Promise<void> {
    try {
      await this.refreshTrendingTopics();
    } catch (error) {
      this.logger.error('Failed scheduled trending refresh', error as Error);
    }
  }

  async refreshTrendingTopics(
    windowHours = DEFAULT_TRENDING_WINDOW_HOURS,
    now = new Date(),
  ): Promise<TrendingTopic[]> {
    const lookbackStart = new Date(
      now.getTime() - TRENDING_LOOKBACK_DAYS * 24 * 3_600_000,
    );

    const recentArticles = await this.articleRepo
      .createQueryBuilder('article')
      .leftJoinAndSelect('article.source', 'source')
      .where('article.publishedAt >= :lookbackStart', { lookbackStart })
      .orderBy('article.publishedAt', 'DESC')
      .getMany();

    const publicArticles = recentArticles.filter(
      (a) =>
        !a.source?.isPrivate &&
        a.kind !== ArticleKind.DIGEST &&
        a.kind !== ArticleKind.NOTICE &&
        a.publishedAt != null,
    );

    const bursts = detectTrendingBursts(
      publicArticles.map((a) => ({
        id: a.id,
        title: a.title,
        content: a.content,
        autoTags: a.autoTags ?? null,
        sourceId: a.source?.id ?? 'unknown',
        publishedAt: a.publishedAt,
      })),
      { now, windowHours },
    );

    await this.trendingRepo.update({ isActive: true }, { isActive: false });

    if (bursts.length === 0) {
      return [];
    }

    const entities = bursts.map((burst) =>
      this.trendingRepo.create({
        term: burst.term,
        zScore: burst.zScore,
        burstMultiplier: burst.burstMultiplier,
        sourcesCount: burst.sourcesCount,
        windowHours: burst.windowHours,
        sampleArticleIds: burst.sampleArticleIds,
        isActive: true,
      }),
    );

    return this.trendingRepo.save(entities);
  }

  async getTrending(limit = 20): Promise<TrendingTopic[]> {
    return this.trendingRepo.find({
      where: { isActive: true },
      order: { zScore: 'DESC', sourcesCount: 'DESC' },
      take: limit,
    });
  }

  async getCluster(
    userId: string,
    clusterId: string,
  ): Promise<StoryClusterResponse> {
    const cluster = await this.clusterRepo.findOne({
      where: { id: clusterId },
    });
    if (!cluster) {
      throw new NotFoundException('Story cluster not found');
    }

    const articles = await this.articleRepo
      .createQueryBuilder('article')
      .leftJoinAndSelect('article.source', 'source')
      .where('article.clusterId = :clusterId', { clusterId })
      .orderBy('article.publishedAt', 'DESC')
      .getMany();

    const subscriptions = await this.subscriptionRepo.find({
      where: { user: { id: userId } as any },
      relations: { source: true },
    });
    const subscribedSourceIds = new Set(
      subscriptions.map((s) => s.source?.id).filter(Boolean),
    );

    const visibleArticles = articles.filter(
      (a) => !a.source?.isPrivate || subscribedSourceIds.has(a.source?.id),
    );

    if (visibleArticles.length === 0) {
      throw new NotFoundException('Story cluster not found');
    }

    // Keep one best article per distinct source
    const bySource = new Map<string, IntelligenceArticle>();
    for (const art of visibleArticles) {
      const srcId = art.source?.id ?? art.id;
      const existing = bySource.get(srcId);
      if (!existing) {
        bySource.set(srcId, art);
      } else {
        const currentLen = stripHtml(art.content).length;
        const existingLen = stripHtml(existing.content).length;
        if (currentLen > existingLen) {
          bySource.set(srcId, art);
        }
      }
    }

    const distinctSourceArticles = [...bySource.values()];
    const distinctSourceNames = [
      ...new Set(
        distinctSourceArticles
          .map((a) => a.source?.name)
          .filter((n): n is string => Boolean(n)),
      ),
    ];

    return {
      clusterId: cluster.id,
      representativeArticleId: cluster.representativeArticleId,
      topicLabel: cluster.topicLabel,
      articleCount: distinctSourceArticles.length,
      sourceNames:
        distinctSourceNames.length > 0
          ? distinctSourceNames
          : cluster.sourceNames,
      articles: distinctSourceArticles.map((article) => ({
        ...article,
        source: toSourceResponse(article.source),
      })),
    };
  }

  private async getUserSubscriptionTagsMap(
    userId: string,
  ): Promise<Map<string, string[]>> {
    const subs = await this.subscriptionRepo.find({
      where: { user: { id: userId } as any },
      relations: { source: true },
    });
    const map = new Map<string, string[]>();
    for (const sub of subs) {
      if (sub.source?.id && Array.isArray(sub.tags)) {
        map.set(sub.source.id, sub.tags);
      }
    }
    return map;
  }

  private async getUserModel(userId: string): Promise<UserClassifierModel> {
    const states = await this.stateRepo
      .createQueryBuilder('state')
      .leftJoinAndSelect('state.article', 'article')
      .leftJoinAndSelect('article.source', 'source')
      .leftJoin('state.user', 'user')
      .where('user.id = :userId', { userId })
      .andWhere('state.feedback IS NOT NULL')
      .getMany();

    let maxUpdatedMs = 0;
    for (const st of states) {
      const ts = st.updatedAt ? new Date(st.updatedAt).getTime() : 0;
      if (ts > maxUpdatedMs) maxUpdatedMs = ts;
    }
    const signature = `${states.length}:${maxUpdatedMs}`;

    const cached = this.modelCache.get(userId);
    if (cached && cached.signature === signature) {
      return cached.model;
    }

    const subTagsMap = await this.getUserSubscriptionTagsMap(userId);

    const samples: LabeledArticleSample[] = [];
    for (const st of states) {
      if (
        (st.feedback !== ArticleFeedback.RELEVANT &&
          st.feedback !== ArticleFeedback.CLICKBAIT) ||
        !st.article
      ) {
        continue;
      }
      const art = st.article;
      samples.push({
        id: art.id,
        title: art.title,
        sourceId: art.source?.id ?? null,
        sourceName: art.source?.name ?? null,
        tags: art.source?.id ? (subTagsMap.get(art.source.id) ?? []) : [],
        autoTags: art.autoTags ?? [],
        feedback: st.feedback,
      });
    }

    const model = trainUserClassifier(samples);
    this.modelCache.set(userId, { signature, model });
    return model;
  }

  async getModelStatus(userId: string): Promise<ModelStatusResponse> {
    const model = await this.getUserModel(userId);
    return {
      relevantCount: model.relevantCount,
      clickbaitCount: model.clickbaitCount,
      isActive: model.isActive,
    };
  }

  async resetModel(userId: string): Promise<ModelResetResponse> {
    const states = await this.stateRepo
      .createQueryBuilder('state')
      .leftJoin('state.user', 'user')
      .where('user.id = :userId', { userId })
      .andWhere('state.feedback IS NOT NULL')
      .getMany();

    if (states.length > 0) {
      for (const st of states) {
        st.feedback = null;
      }
      await this.stateRepo.save(states);
    }

    this.modelCache.delete(userId);

    return {
      success: true,
      reset: true,
      relevantCount: 0,
      clickbaitCount: 0,
      isActive: false,
    };
  }

  async scoreArticlesForUser<T extends Article>(
    userId: string,
    articles: T[],
  ): Promise<ScoredArticle<T>[]> {
    if (articles.length === 0) return [];

    const [model, subTagsMap] = await Promise.all([
      this.getUserModel(userId),
      this.getUserSubscriptionTagsMap(userId),
    ]);

    return articles.map((article) => {
      const typed = article as IntelligenceArticle;
      const sourceId = typed.source?.id ?? null;
      const score = classifyArticle(model, {
        id: typed.id,
        title: typed.title,
        sourceId,
        sourceName: typed.source?.name ?? null,
        tags: sourceId ? (subTagsMap.get(sourceId) ?? []) : [],
        autoTags: typed.autoTags ?? [],
      });

      return {
        ...article,
        relevanceScore: score.relevanceScore,
        isClickbait: score.isClickbait,
      };
    });
  }
}
