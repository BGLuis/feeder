import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { IntelligenceService } from './intelligence.service';
import {
  ProcessArticleJobPayload,
  RefreshTrendingJobPayload,
} from './intelligence.types';

@Processor('intelligence', { concurrency: 4 })
export class IntelligenceProcessor extends WorkerHost {
  private readonly logger = new Logger(IntelligenceProcessor.name);

  constructor(private readonly intelligenceService: IntelligenceService) {
    super();
  }

  async process(
    job: Job<
      Partial<ProcessArticleJobPayload & RefreshTrendingJobPayload>,
      any,
      string
    >,
  ): Promise<any> {
    if (job.name === 'refresh-trending') {
      const topics = await this.intelligenceService.refreshTrendingTopics(
        job.data?.windowHours,
      );
      return { refreshed: topics.length };
    }

    const articleId = job.data?.articleId;
    if (!articleId) {
      this.logger.warn(
        `Intelligence job ${job.id} (${job.name}) missing articleId`,
      );
      return { skipped: true };
    }

    const processed = await this.intelligenceService.processArticle(articleId);

    try {
      await this.intelligenceService.refreshTrendingTopics();
    } catch (error) {
      this.logger.warn(
        `Trending refresh after article ${articleId} failed: ${(error as Error).message}`,
      );
    }

    return {
      processed: Boolean(processed),
      articleId,
      clusterId: processed?.clusterId ?? null,
    };
  }
}
