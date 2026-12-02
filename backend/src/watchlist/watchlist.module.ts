import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertsModule } from '../alerts/alerts.module';
import { AuthModule } from '../auth/auth.module';
import { PageChangeSnapshot } from './entities/page-change-snapshot.entity';
import { PageMonitor } from './entities/page-monitor.entity';
import { WatchlistController } from './watchlist.controller';
import { WatchlistScheduler } from './watchlist.scheduler';
import { WatchlistService } from './watchlist.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PageMonitor, PageChangeSnapshot]),
    AuthModule,
    AlertsModule,
  ],
  controllers: [WatchlistController],
  providers: [WatchlistService, WatchlistScheduler],
  exports: [WatchlistService],
})
export class WatchlistModule {}
