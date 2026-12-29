import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, SelectQueryBuilder } from 'typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import {
  DeliveryMode,
  Source,
  SourceApiConfig,
  SourceType,
} from './entities/source.entity';
import { Subscription } from './entities/subscription.entity';
import { Article } from './entities/article.entity';
import {
  ArticleFeedback,
  UserArticleState,
} from './entities/user-article-state.entity';
import { CustomFeed, CustomFeedMatchMode } from './entities/custom-feed.entity';
import { Notification } from './entities/notification.entity';
import { encryptSecret, isEncrypted } from '../common/crypto/secret-box';
import { SsrfBlockedError } from '../common/net/ssrf-guard';
import {
  ApiConfigDto,
  CreateCustomFeedDto,
  ImportArticleStatesDto,
  ListArticlesQueryDto,
  ListNotificationsQueryDto,
  MarkArticlesReadDto,
  SubscribeDto,
  TestSourceDto,
  UpdateCustomFeedDto,
  UpdateSubscriptionDto,
} from './dto/feeds.dto';
import { runTestSource, TestSourceResult } from './source-preview.helper';
import { FaviconAsset, fetchSiteFavicon } from './favicon.helper';
import {
  hasHiddenConfig,
  toSourceResponse,
  toSubscriptionResponse,
} from './source-response.helper';
import { DiscoveredFeed, discoverFeeds } from './feed-discovery.helper';
import { fullTextWords } from './article-search.helper';
import {
  hasSubscriptionFilter,
  normalizeKeywords,
  SUBSCRIPTION_FILTER_SQL,
} from './subscription-filter.helper';

@Injectable()
export class FeedsService {
  constructor(
    @InjectRepository(Source) private sourceRepository: Repository<Source>,
    @InjectRepository(Subscription)
    private subscriptionRepository: Repository<Subscription>,
    @InjectRepository(Article)
    private articleRepository: Repository<Article>,
    @InjectRepository(UserArticleState)
    private userArticleStateRepository: Repository<UserArticleState>,
    @InjectRepository(CustomFeed)
    private customFeedRepository: Repository<CustomFeed>,
    @InjectRepository(Notification)
    private notificationRepository: Repository<Notification>,
    @InjectQueue('scraper') private scraperQueue: Queue,
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async subscribe(
    userId: string,
    data: SubscribeDto,
    nextFetchDelay?: () => number,
  ) {
    const resolvedName = data.name?.trim() || this.deriveSourceName(data.url);
    const resolvedType = this.resolveSourceType(data);
    const preparedApiConfig = this.prepareApiConfig(data.apiConfig);
    const hasSecretHeaders = Boolean(preparedApiConfig?.headers);
    const isPrivate = Boolean(data.isPrivate || hasSecretHeaders);

    let source: Source | null = null;

    if (!isPrivate) {
      source = await this.sourceRepository.findOne({
        where: { url: data.url, isPrivate: false },
      });
    }

    // A fetch that finds nothing new counts as a miss and pushes the next one
    // back for every subscriber, so a bulk import leaves known feeds alone.
    const needsFetch = !nextFetchDelay || !source?.lastFetchAt;
    const fetchDelayMs = needsFetch ? nextFetchDelay?.() : undefined;

    if (!source) {
      source = new Source();
      source.url = data.url;
      source.name = resolvedName;
      source.isPrivate = isPrivate;
      source.type = resolvedType;
      source.deliveryMode = data.deliveryMode ?? DeliveryMode.INDIVIDUAL;
      source.selectors = data.selectors ?? null;
      source.apiConfig = preparedApiConfig;
      if (fetchDelayMs !== undefined) {
        // The scheduler takes sources without a date first: a bulk import would
        // fill its batches for hours and hold back the feeds of everyone else.
        source.nextFetchAt = new Date(Date.now() + fetchDelayMs);
      }
      await this.sourceRepository.save(source);
    }

    const existingSub = await this.subscriptionRepository.findOne({
      where: { user: { id: userId } as any, source: { id: source.id } },
    });
    if (existingSub) {
      throw new ConflictException('Already subscribed to this source');
    }

    const encryptedState =
      data.isPrivate && data.authStorageState
        ? encryptSecret(data.authStorageState)
        : undefined;

    const subscription = new Subscription();
    subscription.user = { id: userId } as any;
    subscription.source = source;
    subscription.tags =
      data.tags && data.tags.length > 0 ? data.tags : ['default'];
    subscription.customName = resolvedName;
    subscription.isPaused = false;
    subscription.hideFromTimeline = Boolean(data.hideFromTimeline);
    subscription.filterHasImage = Boolean(data.filterHasImage);
    subscription.filterKeywords = normalizeKeywords(data.filterKeywords);
    if (encryptedState) subscription.authStorageState = encryptedState;

    let saved: Subscription;
    try {
      saved = await this.subscriptionRepository.save(subscription);
    } catch (err: any) {
      if (
        err?.code === 'ER_DUP_ENTRY' ||
        err?.errno === 1062 ||
        (err?.name === 'QueryFailedError' &&
          String(err).includes('Duplicate entry'))
      ) {
        throw new ConflictException('Already subscribed to this source');
      }
      throw err;
    }

    if (needsFetch) {
      await this.enqueueFetch(source, encryptedState, fetchDelayMs);
    }

    return toSubscriptionResponse(saved);
  }

  async findAll(userId: string) {
    const subscriptions = await this.subscriptionRepository.find({
      where: { user: { id: userId } },
      relations: { source: true },
    });
    return subscriptions.map(toSubscriptionResponse);
  }

  async getStats(userId: string) {
    const subscriptions = await this.subscriptionRepository.find({
      where: { user: { id: userId } as any },
      relations: { source: true },
    });

    const sourcesCount = subscriptions.filter((s) => !s.isPaused).length;
    const savedCount = await this.userArticleStateRepository
      .createQueryBuilder('uas')
      .innerJoin('uas.user', 'user')
      .where('user.id = :userId', { userId })
      .andWhere('uas.isSaved = :isSaved', { isSaved: true })
      .getCount();

    const sourceIds = [
      ...new Set(subscriptions.map((s) => s.source?.id).filter(Boolean)),
    ];

    if (sourceIds.length === 0) {
      return {
        unreadCount: 0,
        savedCount,
        sourcesCount,
        tagsCount: 0,
        perTagCounts: [],
      };
    }

    const countsBySource = await this.countArticlesBySource(
      userId,
      subscriptions,
    );

    const visibleTimelineSourceIds = new Set(
      subscriptions
        .filter((s) => !s.hideFromTimeline)
        .map((s) => s.source?.id)
        .filter(Boolean),
    );
    let unreadCount = 0;
    for (const [sourceId, { unread }] of countsBySource) {
      if (visibleTimelineSourceIds.has(sourceId)) {
        unreadCount += unread;
      }
    }

    const tagSourceMap = new Map<string, Set<string>>();
    for (const sub of subscriptions) {
      const srcId = sub.source?.id;
      if (!srcId) continue;
      for (const rawTag of sub.tags ?? []) {
        const tag = rawTag.trim();
        if (!tag) continue;
        if (!tagSourceMap.has(tag)) tagSourceMap.set(tag, new Set());
        tagSourceMap.get(tag)!.add(srcId);
      }
    }

    const perTagCounts = [...tagSourceMap.entries()]
      .map(([tag, tagSourceIds]) => {
        let count = 0;
        let tagUnread = 0;
        for (const srcId of tagSourceIds) {
          const stats = countsBySource.get(srcId);
          if (stats) {
            count += stats.total;
            if (visibleTimelineSourceIds.has(srcId)) tagUnread += stats.unread;
          }
        }
        return { tag, count, unreadCount: tagUnread };
      })
      .sort((a, b) => a.tag.localeCompare(b.tag));

    return {
      unreadCount,
      savedCount,
      sourcesCount,
      tagsCount: perTagCounts.length,
      perTagCounts,
    };
  }

  async getUnreadCounts(userId: string) {
    const subscriptions = await this.subscriptionRepository.find({
      where: { user: { id: userId } },
      relations: { source: true },
    });
    if (subscriptions.length === 0) return [];

    const countsBySource = await this.countArticlesBySource(
      userId,
      subscriptions,
    );
    return subscriptions.map((s) => ({
      subscriptionId: s.id,
      sourceId: s.source.id,
      unreadCount: countsBySource.get(s.source.id)?.unread ?? 0,
    }));
  }

  /**
   * Without a sourceId, feeds hidden from the timeline are left alone: the user
   * cannot see there what would be marked. The same goes for articles that the
   * filter of a subscription hides.
   */
  async markArticlesRead(userId: string, dto: MarkArticlesReadDto) {
    const tag = dto.tag?.trim();
    const conditions: string[] = [];
    const params: unknown[] = [userId, userId, dto.before];

    if (dto.sourceId) {
      conditions.push('AND subscription.sourceId = ?');
      params.push(dto.sourceId);
    } else {
      conditions.push('AND subscription.hideFromTimeline = 0');
    }
    if (tag) {
      conditions.push('AND FIND_IN_SET(?, subscription.tags) > 0');
      params.push(tag);
    }

    await this.userArticleStateRepository.query(
      `INSERT INTO user_article_state (id, userId, articleId, isRead)
       SELECT UUID(), ?, article.id, 1
       FROM subscription
       JOIN article ON article.sourceId = subscription.sourceId
       LEFT JOIN user_article_state state
         ON state.articleId = article.id AND state.userId = subscription.userId
       WHERE subscription.userId = ?
         AND (state.id IS NULL OR state.isRead = 0)
         AND (article.publishedAt IS NULL OR article.publishedAt <= ?)
         AND ${SUBSCRIPTION_FILTER_SQL}
         ${conditions.join(' ')}
       ON DUPLICATE KEY UPDATE isRead = 1`,
      params,
    );
    return { success: true };
  }

  async importArticleStates(userId: string, dto: ImportArticleStatesDto) {
    // The extra '' matches no article and keeps IN () valid for an empty list.
    const readIds = ['', ...dto.readIds];
    const savedIds = ['', ...dto.savedIds];
    await this.userArticleStateRepository.query(
      `INSERT INTO user_article_state (id, userId, articleId, isRead, isSaved)
       SELECT UUID(), ?, article.id, article.id IN (?), article.id IN (?)
       FROM subscription
       JOIN article ON article.sourceId = subscription.sourceId
       WHERE subscription.userId = ? AND article.id IN (?)
       ON DUPLICATE KEY UPDATE
         isRead = user_article_state.isRead OR VALUES(isRead),
         isSaved = user_article_state.isSaved OR VALUES(isSaved)`,
      [userId, readIds, savedIds, userId, [...readIds, ...savedIds]],
    );
    return { success: true };
  }

  async setArticleRead(userId: string, articleId: string, isRead: boolean) {
    return this.upsertArticleState(userId, articleId, { isRead });
  }

  async setArticleSaved(userId: string, articleId: string, isSaved: boolean) {
    return this.upsertArticleState(userId, articleId, { isSaved });
  }

  async setArticleFeedback(
    userId: string,
    articleId: string,
    feedback: ArticleFeedback | null,
  ) {
    return this.upsertArticleState(userId, articleId, { feedback });
  }

  async getArticles(userId: string, query: ListArticlesQueryDto = {}) {
    const view = query.view ?? 'all';
    const tag = query.tag?.trim();
    const search = query.search?.trim();
    const clustered = Boolean(query.clustered);
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 50));

    const subQuery = this.subscriptionRepository
      .createQueryBuilder('subscription')
      .leftJoinAndSelect('subscription.source', 'source')
      .leftJoin('subscription.user', 'user')
      .where('user.id = :userId', { userId });

    if (tag) {
      subQuery.andWhere('FIND_IN_SET(:tag, subscription.tags) > 0', { tag });
    }

    let subscriptions = await subQuery.getMany();

    if (query.customFeedId) {
      const customFeed = await this.customFeedRepository.findOne({
        where: { id: query.customFeedId, user: { id: userId } as any },
      });
      if (!customFeed) {
        throw new NotFoundException('Custom feed not found');
      }
      subscriptions = this.filterSubscriptionsByCustomFeed(
        subscriptions,
        customFeed,
      );
    } else {
      subscriptions = subscriptions.filter((s) => !s.hideFromTimeline);
    }

    if (query.sourceId) {
      subscriptions = subscriptions.filter(
        (s) => s.source?.id === query.sourceId,
      );
    }

    if (!subscriptions.length) {
      return { data: [], total: 0, page, limit, totalPages: 0 };
    }

    const sourceIds = [...new Set(subscriptions.map((s) => s.source.id))];

    const articleQuery = this.articleRepository
      .createQueryBuilder('article')
      .leftJoinAndSelect('article.source', 'source')
      .leftJoinAndSelect('article.userStates', 'uas', 'uas.user = :userId', {
        userId,
      })
      .where('source.id IN (:...sourceIds)', { sourceIds })
      .orderBy('article.publishedAt', 'DESC');

    // A saved article stays listed even if a filter set later would hide it.
    if (view !== 'saved' && subscriptions.some(hasSubscriptionFilter)) {
      this.applySubscriptionFilter(articleQuery, userId);
    }

    const searchWords = search ? fullTextWords(search) : '';
    if (searchWords) {
      const relevance =
        'MATCH(article.title, article.content) AGAINST (:searchWords IN NATURAL LANGUAGE MODE)';
      articleQuery
        .andWhere(relevance, { searchWords })
        .addSelect(relevance, 'relevance')
        .orderBy('relevance', 'DESC')
        .addOrderBy('article.publishedAt', 'DESC')
        .addOrderBy('article.id', 'ASC');
    } else if (search) {
      articleQuery.andWhere(
        '(LOWER(article.title) LIKE LOWER(:search) OR LOWER(article.content) LIKE LOWER(:search))',
        { search: `%${search}%` },
      );
    }

    if (view === 'unread') {
      articleQuery.andWhere('(uas.id IS NULL OR uas.isRead = :isRead)', {
        isRead: false,
      });
    } else if (view === 'saved') {
      articleQuery.andWhere('uas.isSaved = :isSaved', { isSaved: true });
    } else if (view === 'for_you') {
      articleQuery.andWhere(
        '(uas.feedback IS NULL OR uas.feedback != :clickbait)',
        { clickbait: ArticleFeedback.CLICKBAIT },
      );
    }

    if (!clustered && view !== 'for_you') {
      const [rows, total] = await articleQuery
        .skip((page - 1) * limit)
        .take(limit)
        .getManyAndCount();

      const clusterCounts = await this.loadClusterCounts(
        rows.map((r) => r.clusterId).filter((c): c is string => Boolean(c)),
      );

      const data = rows.map((article) =>
        this.serializeArticle(
          article,
          article.clusterId ? clusterCounts.get(article.clusterId) : undefined,
        ),
      );
      return {
        data,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      };
    }

    const candidates = await articleQuery.take(500).getMany();
    const candidateRank = new Map(candidates.map((a, i) => [a.id, i]));
    const byCandidateRank = (
      a: { article: Article },
      b: { article: Article },
    ) => candidateRank.get(a.article.id)! - candidateRank.get(b.article.id)!;

    let working: Array<{
      article: Article;
      clusterCount?: number;
      relevanceScore?: number;
    }>;

    if (clustered) {
      const grouped = new Map<
        string,
        { article: Article; clusterCount: number }
      >();
      const unclustered: Array<{ article: Article }> = [];
      for (const article of candidates) {
        if (!article.clusterId) {
          unclustered.push({ article });
          continue;
        }
        const existing = grouped.get(article.clusterId);
        if (existing) {
          existing.clusterCount += 1;
        } else {
          grouped.set(article.clusterId, { article, clusterCount: 1 });
        }
      }
      working = [...unclustered, ...grouped.values()].sort(byCandidateRank);
    } else {
      working = candidates.map((article) => ({ article }));
    }

    if (view === 'for_you') {
      working = await this.rankForYou(userId, working);
      if (searchWords) working.sort(byCandidateRank);
    }

    const total = working.length;
    const paged = working.slice((page - 1) * limit, page * limit);
    const data = paged.map((entry) =>
      this.serializeArticle(
        entry.article,
        entry.clusterCount,
        entry.relevanceScore,
      ),
    );

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async testSource(dto: TestSourceDto): Promise<TestSourceResult> {
    const allowedHosts =
      this.configService?.get<string>('SSRF_ALLOWED_HOSTS', '') ??
      process.env.SSRF_ALLOWED_HOSTS ??
      '';
    const resolvedType = this.resolveSourceType(dto);
    try {
      return await runTestSource(dto, resolvedType, allowedHosts);
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }

  async getFavicon(rawUrl: string): Promise<FaviconAsset | null> {
    const allowedHosts =
      this.configService?.get<string>('SSRF_ALLOWED_HOSTS', '') ??
      process.env.SSRF_ALLOWED_HOSTS ??
      '';
    try {
      return await fetchSiteFavicon(rawUrl, allowedHosts);
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        throw new BadRequestException(err.message);
      }
      return null;
    }
  }

  async discoverFeeds(url: string): Promise<DiscoveredFeed[]> {
    const allowedHosts =
      this.configService?.get<string>('SSRF_ALLOWED_HOSTS', '') ??
      process.env.SSRF_ALLOWED_HOSTS ??
      '';
    try {
      return await discoverFeeds(url, allowedHosts);
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        throw new BadRequestException(err.message);
      }
      throw new BadGatewayException(
        `Could not read the page: ${(err as Error).message}`,
      );
    }
  }

  async updateSubscription(
    userId: string,
    subscriptionId: string,
    data: UpdateSubscriptionDto,
  ) {
    const sub = await this.subscriptionRepository.findOne({
      where: { id: subscriptionId, user: { id: userId } as any },
      relations: { source: true },
    });
    if (!sub) throw new NotFoundException('Subscription not found');

    if (data.customName !== undefined) sub.customName = data.customName;
    if (data.tags !== undefined) sub.tags = data.tags;
    if (data.isPaused !== undefined) sub.isPaused = data.isPaused;
    if (data.hideFromTimeline !== undefined) {
      sub.hideFromTimeline = data.hideFromTimeline;
    }
    if (data.filterHasImage !== undefined) {
      sub.filterHasImage = data.filterHasImage;
    }
    if (data.filterKeywords !== undefined) {
      sub.filterKeywords = normalizeKeywords(data.filterKeywords);
    }

    const sourceChanged =
      data.url !== undefined ||
      data.selectors !== undefined ||
      data.type !== undefined ||
      data.deliveryMode !== undefined ||
      data.apiConfig !== undefined;

    if (sourceChanged) {
      // The copy-on-write below would hand these settings to the user as their
      // own private source, so they are never carried over.
      if (
        hasHiddenConfig(sub.source) &&
        ((sub.source.selectors && !data.selectors) ||
          (sub.source.apiConfig && !data.apiConfig))
      ) {
        throw new BadRequestException(
          'This shared source has extraction settings you cannot see. To change its URL or delivery mode, subscribe again as private with your own settings.',
        );
      }

      const nextUrl = data.url ?? sub.source.url;
      const nextSelectors =
        data.selectors === undefined ? sub.source.selectors : data.selectors;
      const nextApiConfig =
        data.apiConfig === undefined
          ? sub.source.apiConfig
          : this.prepareApiConfig(data.apiConfig);
      const nextDeliveryMode =
        data.deliveryMode ?? sub.source.deliveryMode ?? DeliveryMode.INDIVIDUAL;
      const nextType =
        data.type ??
        (nextApiConfig
          ? SourceType.API
          : nextSelectors
            ? SourceType.SCRAPE
            : SourceType.RSS);

      // A Source row can be shared by many users' subscriptions. Only edit it
      // in place when it is private AND this subscription is its sole owner;
      // otherwise copy-on-write into a fresh private Source so other
      // co-subscribers are not repointed / script-injected.
      const owners = await this.subscriptionRepository.count({
        where: { source: { id: sub.source.id } },
      });
      const soleOwner = sub.source.isPrivate && owners <= 1;

      if (soleOwner) {
        sub.source.url = nextUrl;
        sub.source.selectors = nextSelectors;
        sub.source.apiConfig = nextApiConfig;
        sub.source.deliveryMode = nextDeliveryMode;
        sub.source.type = nextType;
        sub.source.etag = null;
        sub.source.lastModified = null;
        await this.sourceRepository.save(sub.source);
        // save() skips a column that was already NULL when it read the row, so
        // it would keep what a job in flight for the old URL stored since then.
        await this.sourceRepository.update(sub.source.id, {
          etag: null,
          lastModified: null,
        });
      } else {
        const clone = new Source();
        clone.url = nextUrl;
        clone.name = sub.source.name;
        clone.isPrivate = true;
        clone.selectors = nextSelectors;
        clone.apiConfig = nextApiConfig;
        clone.deliveryMode = nextDeliveryMode;
        clone.type = nextType;
        await this.sourceRepository.save(clone);
        sub.source = clone;
      }
    }

    return toSubscriptionResponse(await this.subscriptionRepository.save(sub));
  }

  async refreshSubscription(userId: string, subscriptionId: string) {
    const sub = await this.subscriptionRepository.findOne({
      where: { id: subscriptionId, user: { id: userId } as any },
      relations: { source: true },
    });
    if (!sub) throw new NotFoundException('Subscription not found');

    await this.enqueueFetch(sub.source, sub.authStorageState);

    return { success: true };
  }

  async deleteSubscription(userId: string, subscriptionId: string) {
    const sub = await this.subscriptionRepository.findOne({
      where: { id: subscriptionId, user: { id: userId } as any },
      relations: { source: true },
    });
    if (!sub) throw new NotFoundException('Subscription not found');

    await this.subscriptionRepository.delete(sub.id);

    if (sub.source?.isPrivate) {
      const remainingOwners = await this.subscriptionRepository.count({
        where: { source: { id: sub.source.id } },
      });
      if (remainingOwners === 0) {
        await this.sourceRepository.delete(sub.source.id);
      }
    }

    return { success: true };
  }

  // ----------------------------------------------------------- Custom Feeds --

  async getCustomFeeds(userId: string) {
    return this.customFeedRepository.find({
      where: { user: { id: userId } as any },
      order: { createdAt: 'ASC' },
    });
  }

  async createCustomFeed(userId: string, dto: CreateCustomFeedDto) {
    const feed = new CustomFeed();
    feed.user = { id: userId } as any;
    feed.name = dto.name.trim();
    feed.icon = dto.icon ?? null;
    feed.color = dto.color ?? null;
    feed.subscriptionIds = dto.subscriptionIds ?? null;
    feed.tags = dto.tags ?? null;
    if (dto.matchMode) feed.matchMode = dto.matchMode;
    if (dto.deliveryOverride) feed.deliveryOverride = dto.deliveryOverride;
    if (dto.notifyEnabled !== undefined) feed.notifyEnabled = dto.notifyEnabled;
    if (dto.notifyMode) feed.notifyMode = dto.notifyMode;
    if (dto.defaultDensity) feed.defaultDensity = dto.defaultDensity;
    return this.customFeedRepository.save(feed);
  }

  async updateCustomFeed(userId: string, id: string, dto: UpdateCustomFeedDto) {
    const feed = await this.customFeedRepository.findOne({
      where: { id, user: { id: userId } as any },
    });
    if (!feed) throw new NotFoundException('Custom feed not found');

    if (dto.name !== undefined) feed.name = dto.name.trim();
    if (dto.icon !== undefined) feed.icon = dto.icon;
    if (dto.color !== undefined) feed.color = dto.color;
    if (dto.subscriptionIds !== undefined) {
      feed.subscriptionIds = dto.subscriptionIds;
    }
    if (dto.tags !== undefined) feed.tags = dto.tags;
    if (dto.matchMode !== undefined) feed.matchMode = dto.matchMode;
    if (dto.deliveryOverride !== undefined) {
      feed.deliveryOverride = dto.deliveryOverride;
    }
    if (dto.notifyEnabled !== undefined) {
      feed.notifyEnabled = dto.notifyEnabled;
    }
    if (dto.notifyMode !== undefined) feed.notifyMode = dto.notifyMode;
    if (dto.defaultDensity !== undefined) {
      feed.defaultDensity = dto.defaultDensity;
    }

    return this.customFeedRepository.save(feed);
  }

  async deleteCustomFeed(userId: string, id: string) {
    const feed = await this.customFeedRepository.findOne({
      where: { id, user: { id: userId } as any },
    });
    if (!feed) throw new NotFoundException('Custom feed not found');
    await this.customFeedRepository.delete(feed.id);
    return { success: true };
  }

  async getCustomFeedArticles(
    userId: string,
    id: string,
    query: ListArticlesQueryDto = {},
  ) {
    return this.getArticles(userId, { ...query, customFeedId: id });
  }

  // ---------------------------------------------------------- Notifications --

  async getNotifications(
    userId: string,
    query: ListNotificationsQueryDto = {},
  ) {
    const limit = Math.min(100, Math.max(1, query.limit ?? 50));
    const where: Record<string, any> = { user: { id: userId } };
    if (query.unreadOnly) {
      where.isRead = false;
    }

    const [data, total] = await this.notificationRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      take: limit,
    });
    const unreadCount = await this.notificationRepository.count({
      where: { user: { id: userId } as any, isRead: false },
    });

    return { data, unreadCount, total };
  }

  async markNotificationRead(userId: string, id: string) {
    const notification = await this.notificationRepository.findOne({
      where: { id, user: { id: userId } as any },
    });
    if (!notification) throw new NotFoundException('Notification not found');

    if (!notification.isRead) {
      notification.isRead = true;
      await this.notificationRepository.save(notification);
    }
    return { success: true, id };
  }

  async markAllNotificationsRead(userId: string) {
    const result = await this.notificationRepository.update(
      { user: { id: userId } as any, isRead: false },
      { isRead: true },
    );
    return { success: true, affected: result.affected ?? 0 };
  }

  // ---------------------------------------------------------------- Helpers --

  private async upsertArticleState(
    userId: string,
    articleId: string,
    patch: Partial<Pick<UserArticleState, 'isRead' | 'isSaved' | 'feedback'>>,
  ) {
    const follows = await this.subscriptionRepository.existsBy({
      user: { id: userId },
      source: { articles: { id: articleId } },
    });
    if (!follows) throw new NotFoundException('Article not found');

    const key = { user: { id: userId }, article: { id: articleId } };
    // Retention may delete the article after the check above.
    await this.userArticleStateRepository
      .upsert({ ...key, ...patch }, ['user', 'article'])
      .catch((err: { code?: string }) => {
        if (err.code === 'ER_NO_REFERENCED_ROW_2') {
          throw new NotFoundException('Article not found');
        }
        throw err;
      });

    const saved = await this.userArticleStateRepository.findOneByOrFail(key);
    return {
      articleId,
      isRead: saved.isRead,
      isSaved: saved.isSaved,
      feedback: saved.feedback ?? null,
      updatedAt: saved.updatedAt,
    };
  }

  private applySubscriptionFilter(
    articleQuery: SelectQueryBuilder<Article>,
    userId: string,
  ) {
    articleQuery.innerJoin(
      Subscription,
      'subscription',
      `subscription.source = source.id AND subscription.user = :userId AND ${SUBSCRIPTION_FILTER_SQL}`,
      { userId },
    );
  }

  private async countArticlesBySource(
    userId: string,
    subscriptions: Subscription[],
  ): Promise<Map<string, { total: number; unread: number }>> {
    const sourceIds = subscriptions.map((s) => s.source?.id).filter(Boolean);
    const query = this.articleRepository
      .createQueryBuilder('article')
      .select('source.id', 'sourceId')
      .addSelect('COUNT(article.id)', 'totalCount')
      .addSelect(
        'SUM(CASE WHEN uas.isRead IS NULL OR uas.isRead = false THEN 1 ELSE 0 END)',
        'unreadCount',
      )
      .innerJoin('article.source', 'source')
      .leftJoin('article.userStates', 'uas', 'uas.user = :userId', { userId })
      .where('source.id IN (:...sourceIds)', { sourceIds })
      .groupBy('source.id');
    if (subscriptions.some(hasSubscriptionFilter)) {
      this.applySubscriptionFilter(query, userId);
    }
    const rows = await query.getRawMany<{
      sourceId: string;
      totalCount: string;
      unreadCount: string;
    }>();

    return new Map(
      rows.map((row) => [
        row.sourceId,
        {
          total: Number(row.totalCount ?? 0),
          unread: Number(row.unreadCount ?? 0),
        },
      ]),
    );
  }

  private filterSubscriptionsByCustomFeed(
    subscriptions: Subscription[],
    customFeed: CustomFeed,
  ): Subscription[] {
    const subIdsSet = new Set(customFeed.subscriptionIds ?? []);
    const tagsSet = new Set(
      (customFeed.tags ?? [])
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    );

    if (subIdsSet.size === 0 && tagsSet.size === 0) {
      return [];
    }

    return subscriptions.filter((sub) => {
      const subTagsLower = new Set(
        (sub.tags ?? []).map((t) => t.trim().toLowerCase()),
      );
      if (customFeed.matchMode === CustomFeedMatchMode.ALL) {
        const subMatch = subIdsSet.size === 0 || subIdsSet.has(sub.id);
        const tagsMatch =
          tagsSet.size === 0 ||
          [...tagsSet].every((tag) => subTagsLower.has(tag));
        return subMatch && tagsMatch;
      }
      const subMatch = subIdsSet.size > 0 && subIdsSet.has(sub.id);
      const tagsMatch =
        tagsSet.size > 0 && [...tagsSet].some((tag) => subTagsLower.has(tag));
      return subMatch || tagsMatch;
    });
  }

  private async loadClusterCounts(
    clusterIds: string[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    const uniqueIds = [...new Set(clusterIds)];
    if (uniqueIds.length === 0) return counts;

    const rows = await this.articleRepository
      .createQueryBuilder('article')
      .select('article.clusterId', 'clusterId')
      .addSelect('COUNT(article.id)', 'cnt')
      .where('article.clusterId IN (:...uniqueIds)', { uniqueIds })
      .groupBy('article.clusterId')
      .getRawMany<{ clusterId: string; cnt: string }>();

    for (const row of rows) {
      counts.set(row.clusterId, Number(row.cnt ?? 1));
    }
    return counts;
  }

  private async rankForYou(
    userId: string,
    entries: Array<{ article: Article; clusterCount?: number }>,
  ): Promise<
    Array<{
      article: Article;
      clusterCount?: number;
      relevanceScore: number;
    }>
  > {
    try {
      // Optional cross-module lookup so FeedsService works standalone before
      // IntelligenceModule is merged and delegates to it when present.
      const intelModulePath = '../intelligence/intelligence.service';
      const mod = await import(intelModulePath);
      const intelClass = mod?.IntelligenceService;
      const intelService = intelClass
        ? this.moduleRef?.get(intelClass, { strict: false })
        : null;
      if (
        intelService &&
        typeof intelService.scoreArticlesForUser === 'function'
      ) {
        const scored = await intelService.scoreArticlesForUser(
          userId,
          entries.map((e) => e.article),
        );
        const byId = new Map<
          string,
          { relevanceScore: number; isClickbait: boolean }
        >();
        if (Array.isArray(scored)) {
          for (const item of scored) {
            const id = item?.id ?? item?.articleId ?? item?.article?.id;
            if (id) {
              byId.set(id, {
                relevanceScore: Number(item.relevanceScore ?? 0.5),
                isClickbait: Boolean(item.isClickbait),
              });
            }
          }
        }
        return entries
          .map((e) => {
            const s = byId.get(e.article.id);
            return {
              ...e,
              relevanceScore: s?.relevanceScore ?? 0.5,
              isClickbait: s?.isClickbait ?? false,
            };
          })
          .filter((e) => !e.isClickbait)
          .sort((a, b) => {
            if (b.relevanceScore !== a.relevanceScore) {
              return b.relevanceScore - a.relevanceScore;
            }
            return (
              (b.article.publishedAt?.getTime() ?? 0) -
              (a.article.publishedAt?.getTime() ?? 0)
            );
          })
          .map(({ article, clusterCount, relevanceScore }) => ({
            article,
            clusterCount,
            relevanceScore,
          }));
      }
    } catch {
      // IntelligenceModule not present yet; fall back to local feedback heuristic.
    }

    const pastFeedback = await this.userArticleStateRepository.find({
      where: { user: { id: userId } as any },
      relations: { article: { source: true } },
    });
    const sourceBoost = new Map<string, number>();
    for (const st of pastFeedback) {
      const srcId = st.article?.source?.id;
      if (!srcId || !st.feedback) continue;
      const delta = st.feedback === ArticleFeedback.RELEVANT ? 0.15 : -0.25;
      sourceBoost.set(srcId, (sourceBoost.get(srcId) ?? 0) + delta);
    }

    return entries
      .map((entry) => {
        const title = entry.article.title ?? '';
        const hasClickbaitPunct = /[!?]{2,}/.test(title);
        const base =
          0.5 +
          (sourceBoost.get(entry.article.source?.id ?? '') ?? 0) -
          (hasClickbaitPunct ? 0.3 : 0);
        const relevanceScore = Math.max(0, Math.min(1, base));
        return { ...entry, relevanceScore };
      })
      .sort((a, b) => {
        if (b.relevanceScore !== a.relevanceScore) {
          return b.relevanceScore - a.relevanceScore;
        }
        return (
          (b.article.publishedAt?.getTime() ?? 0) -
          (a.article.publishedAt?.getTime() ?? 0)
        );
      });
  }

  private serializeArticle(
    article: Article,
    clusterCount?: number,
    relevanceScore?: number,
  ) {
    const state = article.userStates?.[0];
    return {
      id: article.id,
      source: toSourceResponse(article.source),
      kind: article.kind,
      title: article.title,
      url: article.url,
      content: article.content,
      imageUrl: article.imageUrl,
      batchItems: article.batchItems ?? null,
      extractiveSummary: article.extractiveSummary ?? null,
      autoTags: article.autoTags ?? null,
      entities: article.entities ?? null,
      simhash: article.simhash ?? null,
      clusterId: article.clusterId ?? null,
      publishedAt: article.publishedAt,
      isRead: state?.isRead ?? false,
      isSaved: state?.isSaved ?? false,
      feedback: state?.feedback ?? null,
      ...(clusterCount !== undefined ? { clusterCount } : {}),
      ...(relevanceScore !== undefined ? { relevanceScore } : {}),
    };
  }

  private deriveSourceName(rawUrl: string): string {
    try {
      const hostname = new URL(rawUrl).hostname.replace(/^www\./i, '');
      return hostname || 'Untitled Feed';
    } catch {
      return 'Untitled Feed';
    }
  }

  private resolveSourceType(dto: {
    type?: SourceType;
    apiConfig?: unknown;
    selectors?: unknown;
  }): SourceType {
    if (dto.type) return dto.type;
    if (dto.apiConfig) return SourceType.API;
    if (dto.selectors) return SourceType.SCRAPE;
    return SourceType.RSS;
  }

  private prepareApiConfig(
    apiConfig: ApiConfigDto | SourceApiConfig | null | undefined,
  ): SourceApiConfig | null {
    if (!apiConfig) return null;
    const copy: SourceApiConfig = { ...apiConfig };
    if (copy.headers !== undefined && copy.headers !== null) {
      if (typeof copy.headers === 'object') {
        if (Object.keys(copy.headers).length > 0) {
          copy.headers = encryptSecret(JSON.stringify(copy.headers));
        } else {
          delete copy.headers;
        }
      } else if (typeof copy.headers === 'string') {
        const trimmed = copy.headers.trim();
        if (trimmed && !isEncrypted(trimmed)) {
          copy.headers = encryptSecret(trimmed);
        } else if (!trimmed) {
          delete copy.headers;
        }
      }
    }
    return copy;
  }

  /**
   * Manual "fetch now" (subscribe / refresh). authStorageState is passed through
   * already-encrypted; the processor decrypts it. No deterministic jobId here —
   * the user asked for an immediate run. The cron scheduler dedupes separately.
   */
  private async enqueueFetch(
    source: Source,
    authStorageState?: string,
    delayMs?: number,
  ) {
    const data = { url: source.url, sourceId: source.id, authStorageState };
    if (delayMs === undefined) {
      await this.scraperQueue.add('fetch', data);
    } else {
      await this.scraperQueue.add('fetch', data, { delay: delayMs });
    }
  }
}
