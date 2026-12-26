import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SubscribeDto } from './dto/feeds.dto';
import { SourceType } from './entities/source.entity';
import { FETCH_SPACING_MS } from './feeds.scheduler';
import { FeedsService } from './feeds.service';
import { buildOpml, parseOpml } from './opml.helper';

/** Stays below the 1 MB body limit nginx applies by default. */
export const OPML_MAX_BYTES = 512 * 1024;
export const OPML_MAX_FEEDS = 5000;
/** New feeds one request subscribes to; sending the file again goes on. */
export const OPML_MAX_NEW_FEEDS = 500;
const NAME_MAX_LENGTH = 200;
/**
 * Every feed costs a few disk writes, and nginx gives up on the answer after
 * 60 s. Half of the default connection pool stays free for other requests.
 */
const SUBSCRIBE_CONCURRENCY = 5;

export interface OpmlImportResult {
  imported: number;
  alreadySubscribed: number;
  /** Valid new feeds left for the next import of the same file. */
  remaining: number;
  rejected: { url: string; reason: string }[];
}

@Injectable()
export class OpmlService {
  private readonly logger = new Logger(OpmlService.name);
  /**
   * Users with an import running. A retry after a proxy timeout overlaps with
   * the first request, and both would create the private feeds.
   */
  private readonly importing = new Set<string>();

  constructor(private readonly feedsService: FeedsService) {}

  /** OPML only describes RSS feeds; the other sources are counted as omitted. */
  async exportFeeds(userId: string) {
    const subscriptions = await this.feedsService.findAll(userId);
    const feeds = subscriptions.filter(
      ({ source }) => source.type === SourceType.RSS,
    );
    const opml = buildOpml(
      feeds.map(({ source, customName, tags }) => ({
        url: source.url,
        name: customName || source.name,
        tags: tags ?? [],
        isPrivate: source.isPrivate,
      })),
    );
    return { opml, omitted: subscriptions.length - feeds.length };
  }

  async importFeeds(userId: string, file: Buffer): Promise<OpmlImportResult> {
    if (this.importing.has(userId)) {
      throw new ConflictException('An import is already running');
    }
    this.importing.add(userId);
    try {
      return await this.runImport(userId, file);
    } finally {
      this.importing.delete(userId);
    }
  }

  private async runImport(
    userId: string,
    file: Buffer,
  ): Promise<OpmlImportResult> {
    const feeds = await parseOpml(file);
    if (feeds.length > OPML_MAX_FEEDS) {
      throw new BadRequestException(
        `The file lists ${feeds.length} feeds, the maximum is ${OPML_MAX_FEEDS}`,
      );
    }

    // subscribe() never reuses a private Source, so importing a private feed
    // again would duplicate it instead of raising a conflict.
    const subscriptions = await this.feedsService.findAll(userId);
    const subscribedUrls = new Set(
      subscriptions.map((s) => s.source.url.trim()),
    );

    const result: OpmlImportResult = {
      imported: 0,
      alreadySubscribed: 0,
      remaining: 0,
      rejected: [],
    };
    const accepted: SubscribeDto[] = [];
    for (const { url, name, tags, isPrivate } of feeds) {
      if (subscribedUrls.has(url)) {
        result.alreadySubscribed++;
        continue;
      }

      const dto = plainToInstance(SubscribeDto, {
        url,
        name: name?.slice(0, NAME_MAX_LENGTH),
        tags,
        isPrivate,
        type: SourceType.RSS,
      });
      const errors = await validate(dto);
      if (errors.length > 0) {
        const reason = errors
          .flatMap((error) => Object.values(error.constraints ?? {}))
          .join('; ');
        result.rejected.push({ url, reason });
        continue;
      }
      if (accepted.length < OPML_MAX_NEW_FEEDS) {
        accepted.push(dto);
      } else {
        result.remaining++;
      }
    }

    for (let i = 0; i < accepted.length; i += SUBSCRIBE_CONCURRENCY) {
      await Promise.all(
        accepted
          .slice(i, i + SUBSCRIBE_CONCURRENCY)
          .map((dto, offset) =>
            this.subscribe(
              userId,
              dto,
              (i + offset) * FETCH_SPACING_MS,
              result,
            ),
          ),
      );
    }
    return result;
  }

  private async subscribe(
    userId: string,
    dto: SubscribeDto,
    fetchDelayMs: number,
    result: OpmlImportResult,
  ) {
    try {
      await this.feedsService.subscribe(userId, dto, fetchDelayMs);
      result.imported++;
    } catch (err) {
      if (err instanceof ConflictException) {
        result.alreadySubscribed++;
        return;
      }
      this.logger.error(
        `OPML import: could not subscribe user ${userId} to a feed: ${(err as Error).message}`,
      );
      result.rejected.push({ url: dto.url, reason: 'could not be saved' });
    }
  }
}
