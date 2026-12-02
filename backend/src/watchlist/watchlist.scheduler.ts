import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { WatchlistService } from './watchlist.service';

@Injectable()
export class WatchlistScheduler {
  private readonly logger = new Logger(WatchlistScheduler.name);

  constructor(private readonly watchlistService: WatchlistService) {}

  @Cron('*/5 * * * *')
  async checkDueMonitors(): Promise<void> {
    const result = await this.watchlistService.checkDueMonitors();
    if (result.checked > 0) {
      this.logger.log(
        `Watchlist check completed: ${result.checked} checked, ${result.changed} changed`,
      );
    }
  }
}
