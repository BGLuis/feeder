import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

export const KEEP_NEWEST_PER_SOURCE = 100;
export const RETENTION_BATCH_SIZE = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ArticleRetentionService {
  private readonly logger = new Logger(ArticleRetentionService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  @Cron('15 4 * * *')
  async deleteOldArticles(): Promise<number> {
    const days = this.config.get<number>('ARTICLE_RETENTION_DAYS', 0);
    if (!(days > 0)) return 0;

    const cutoff = new Date(Date.now() - days * DAY_MS);
    const sources: { sourceId: string }[] = await this.dataSource.query(
      'SELECT sourceId FROM article GROUP BY sourceId HAVING COUNT(*) > ?',
      [KEEP_NEWEST_PER_SOURCE],
    );

    let deleted = 0;
    for (const { sourceId } of sources) {
      try {
        const ids = await this.findExpiredIds(sourceId, cutoff);
        for (let i = 0; i < ids.length; i += RETENTION_BATCH_SIZE) {
          deleted += await this.deleteBatch(
            sourceId,
            ids.slice(i, i + RETENTION_BATCH_SIZE),
          );
        }
      } catch (error) {
        this.logger.error(
          `Article retention failed for source ${sourceId}: ${(error as Error).message}`,
        );
      }
    }

    this.logger.log(`Deleted ${deleted} articles older than ${days} days`);
    return deleted;
  }

  /**
   * Ranks per kind, not only per source: DIGEST sources dedupe against their
   * latest digests, which newer articles of another kind must not push out.
   * Articles without a publishedAt have an unknown age and never match.
   * publishedAt comes from the site and may be wrong or old on arrival, so
   * createdAt must be past the window too; it is null on articles older than
   * the column.
   */
  private async findExpiredIds(
    sourceId: string,
    cutoff: Date,
  ): Promise<string[]> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM (
        SELECT id, publishedAt, createdAt,
          ROW_NUMBER() OVER (PARTITION BY kind ORDER BY publishedAt DESC, id DESC) AS newestRank
        FROM article WHERE sourceId = ?
      ) ranked
      WHERE newestRank > ? AND publishedAt < ?
        AND (createdAt IS NULL OR createdAt < ?)`,
      [sourceId, KEEP_NEWEST_PER_SOURCE, cutoff, cutoff],
    );
    return rows.map((row) => row.id);
  }

  /**
   * Locks the articles, then their user states, so the saved/feedback check
   * still holds at commit: a user saving one of them either finishes first, and
   * the article stays, or waits. The state query has no filter because READ
   * COMMITTED, chosen to avoid deadlocks on gap locks, only keeps locks on rows
   * the query returns. The index hints keep MySQL from scanning a small table:
   * the DELETE would wait for locked articles outside the batch, and the state
   * query for the uncommitted state of a user who is waiting for the article, a
   * deadlock. Articles locked by someone else are left for the next run. The
   * source is locked first because deleting a source locks it before its
   * articles.
   */
  private deleteBatch(sourceId: string, ids: string[]): Promise<number> {
    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await manager.query('SELECT id FROM source WHERE id = ? FOR SHARE', [
        sourceId,
      ]);
      const articles: { id: string }[] = await manager.query(
        'SELECT id FROM article WHERE id IN (?) FOR UPDATE SKIP LOCKED',
        [ids],
      );
      if (articles.length === 0) return 0;

      const states: {
        articleId: string;
        isSaved: number;
        feedback: unknown;
      }[] = await manager.query(
        `SELECT /*+ INDEX(user_article_state) */ articleId, isSaved, feedback
          FROM user_article_state WHERE articleId IN (?) FOR SHARE`,
        [articles.map((article) => article.id)],
      );
      const kept = new Set(
        states
          .filter((state) => state.isSaved || state.feedback !== null)
          .map((state) => state.articleId),
      );
      const expired = articles
        .map((article) => article.id)
        .filter((id) => !kept.has(id));
      if (expired.length === 0) return 0;

      // The id may be there already: an intelligence job that was saving the
      // article when it was deleted inserts it again.
      await manager.query(
        `INSERT INTO deleted_article (id, sourceId, url)
        SELECT id, sourceId, url FROM article WHERE id IN (?)
        ON DUPLICATE KEY UPDATE id = deleted_article.id`,
        [expired],
      );
      const result: { affectedRows: number } = await manager.query(
        'DELETE /*+ INDEX(article PRIMARY) */ FROM article WHERE id IN (?)',
        [expired],
      );
      return result.affectedRows;
    });
  }
}
