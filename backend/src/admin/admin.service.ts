import { InjectQueue } from '@nestjs/bullmq';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { DataSource, Repository } from 'typeorm';
import { Article } from '../feeds/entities/article.entity';
import { Source, SourceType } from '../feeds/entities/source.entity';

export interface QueueCounts {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
}

export interface AdminOverview {
  db: { status: 'up' | 'down'; latencyMs: number };
  redis: { status: 'up' | 'down' };
  totalArticles: number;
  totalSources: number;
  activeSourcesCount: number;
  dormantSourcesCount: number;
  queues: {
    scraper: QueueCounts;
    webhooks: QueueCounts;
    intelligence: QueueCounts;
  };
  recentLogs: string[];
}

export interface FailingSource {
  id: string;
  name: string | null;
  url: string | null;
  type: SourceType;
  isPrivate: boolean;
  lastError: string | null;
  lastErrorAt: Date | null;
  consecutiveMisses: number;
  nextFetchAt: Date | null;
  subscriberCount: number;
}

const LOG_BUFFER_MAX = 50;
const FAILING_SOURCES_MAX = 50;

@Injectable()
export class AdminService implements OnModuleDestroy {
  private readonly logger = new Logger(AdminService.name);
  private readonly logBuffer: string[] = [];

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Source)
    private readonly sourceRepository: Repository<Source>,
    @InjectRepository(Article)
    private readonly articleRepository: Repository<Article>,
    @Inject('ADMIN_REDIS_CLIENT') private readonly redisClient: Redis,
    @InjectQueue('scraper') private readonly scraperQueue: Queue,
    @InjectQueue('webhooks') private readonly webhooksQueue: Queue,
    @Optional()
    @InjectQueue('intelligence')
    private readonly intelligenceQueue?: Queue,
  ) {}

  async onModuleDestroy() {
    await this.redisClient.quit().catch(() => undefined);
  }

  async getOverview(): Promise<AdminOverview> {
    let dbStatus: 'up' | 'down' = 'down';
    let latencyMs = 0;
    const dbStart = Date.now();
    try {
      await this.dataSource.query('SELECT 1');
      dbStatus = 'up';
      latencyMs = Date.now() - dbStart;
    } catch (error) {
      this.logger.error('Admin DB ping failed', error as Error);
      this.recordLog(`ERROR db ping failed: ${(error as Error).message}`);
    }

    let redisStatus: 'up' | 'down' = 'down';
    try {
      const pong = await this.redisClient.ping();
      if (pong === 'PONG') redisStatus = 'up';
    } catch (error) {
      this.logger.error('Admin Redis ping failed', error as Error);
      this.recordLog(`ERROR redis ping failed: ${(error as Error).message}`);
    }

    const [
      totalArticles,
      totalSources,
      activeSourcesCount,
      dormantSourcesCount,
      scraper,
      webhooks,
      intelligence,
      recentSourceLogs,
    ] = await Promise.all([
      this.articleRepository.count(),
      this.sourceRepository.count(),
      this.countActiveSources(),
      this.countDormantSources(),
      this.getQueueCounts(this.scraperQueue),
      this.getQueueCounts(this.webhooksQueue),
      this.getQueueCounts(this.intelligenceQueue),
      this.loadRecentSourceLogs(),
    ]);

    const recentLogs = [...this.logBuffer, ...recentSourceLogs].slice(0, 30);

    return {
      db: { status: dbStatus, latencyMs },
      redis: { status: redisStatus },
      totalArticles,
      totalSources,
      activeSourcesCount,
      dormantSourcesCount,
      queues: {
        scraper,
        webhooks,
        intelligence,
      },
      recentLogs,
    };
  }

  async getFailingSources(): Promise<FailingSource[]> {
    const { entities, raw } = await this.sourceRepository
      .createQueryBuilder('source')
      .select([
        'source.id',
        'source.name',
        'source.url',
        'source.type',
        'source.isPrivate',
        'source.lastError',
        'source.lastErrorAt',
        'source.consecutiveMisses',
        'source.nextFetchAt',
      ])
      .addSelect('COUNT(subscription.id)', 'subscriberCount')
      .leftJoin('source.subscriptions', 'subscription')
      .where('source.lastError IS NOT NULL')
      .groupBy('source.id')
      .orderBy('source.lastErrorAt', 'DESC')
      .limit(FAILING_SOURCES_MAX)
      .getRawAndEntities<{ subscriberCount: string }>();

    return entities.map((source, i) => ({
      id: source.id,
      // A private feed belongs to one user and its URL often embeds a token,
      // which fetch error messages repeat.
      name: source.isPrivate ? null : source.name,
      url: source.isPrivate ? null : source.url,
      type: source.type,
      isPrivate: source.isPrivate,
      lastError: source.isPrivate ? null : source.lastError,
      lastErrorAt: source.lastErrorAt,
      consecutiveMisses: source.consecutiveMisses,
      nextFetchAt: source.nextFetchAt,
      subscriberCount: Number(raw[i].subscriberCount),
    }));
  }

  async fetchAllActiveSources(): Promise<{ queuedCount: number }> {
    const sources = await this.sourceRepository
      .createQueryBuilder('source')
      .innerJoin('source.subscriptions', 'subscription')
      .where('subscription.isPaused = :isPaused', { isPaused: false })
      .distinct(true)
      .getMany();

    for (const source of sources) {
      await this.scraperQueue.add('fetch', {
        url: source.url,
        sourceId: source.id,
      });
    }

    this.recordLog(
      `INFO admin fetch-all enqueued ${sources.length} active subscribed sources`,
    );
    return { queuedCount: sources.length };
  }

  async pruneDormantSources(): Promise<{ deletedCount: number }> {
    const dormant = await this.sourceRepository
      .createQueryBuilder('source')
      .leftJoin('source.subscriptions', 'subscription')
      .where('source.isPrivate = :isPrivate', { isPrivate: false })
      .andWhere('subscription.id IS NULL')
      .select(['source.id'])
      .getMany();

    if (dormant.length === 0) {
      return { deletedCount: 0 };
    }

    const result = await this.sourceRepository.delete(dormant.map((s) => s.id));
    const deletedCount = result.affected ?? dormant.length;
    this.recordLog(
      `INFO admin pruned ${deletedCount} dormant public sources with 0 subscribers`,
    );
    return { deletedCount };
  }

  private async countActiveSources(): Promise<number> {
    const row = await this.sourceRepository
      .createQueryBuilder('source')
      .innerJoin('source.subscriptions', 'subscription')
      .where('subscription.isPaused = :isPaused', { isPaused: false })
      .select('COUNT(DISTINCT source.id)', 'cnt')
      .getRawOne<{ cnt: string }>();
    return Number(row?.cnt ?? 0);
  }

  private async countDormantSources(): Promise<number> {
    return this.sourceRepository
      .createQueryBuilder('source')
      .leftJoin('source.subscriptions', 'subscription')
      .where('subscription.id IS NULL')
      .getCount();
  }

  private async getQueueCounts(queue?: Queue): Promise<QueueCounts> {
    if (!queue) {
      return { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 };
    }
    try {
      const counts = await queue.getJobCounts(
        'waiting',
        'active',
        'completed',
        'failed',
        'delayed',
      );
      return {
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        completed: counts.completed ?? 0,
        failed: counts.failed ?? 0,
        delayed: counts.delayed ?? 0,
      };
    } catch {
      return { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0 };
    }
  }

  private async loadRecentSourceLogs(): Promise<string[]> {
    try {
      const recentSources = await this.sourceRepository
        .createQueryBuilder('source')
        .where(
          'source.lastFetchAt IS NOT NULL OR source.lastErrorAt IS NOT NULL',
        )
        .orderBy('COALESCE(source.lastErrorAt, source.lastFetchAt)', 'DESC')
        .take(15)
        .getMany();

      return recentSources.map((s) => {
        const name = s.isPrivate ? `private:${s.id}` : s.name;
        if (s.lastError && s.lastErrorAt) {
          const detail = s.isPrivate
            ? 'fetch failed'
            : `(${s.url}): ${s.lastError}`;
          return `[${s.lastErrorAt.toISOString()}] ERROR source=${name} ${detail}`;
        }
        const ts = s.lastFetchAt
          ? s.lastFetchAt.toISOString()
          : new Date().toISOString();
        return `[${ts}] INFO source=${name} synced (misses=${s.consecutiveMisses ?? 0})`;
      });
    } catch {
      return [];
    }
  }

  private recordLog(line: string) {
    const stamped = `[${new Date().toISOString()}] ${line}`;
    this.logBuffer.unshift(stamped);
    if (this.logBuffer.length > LOG_BUFFER_MAX) {
      this.logBuffer.length = LOG_BUFFER_MAX;
    }
  }
}
