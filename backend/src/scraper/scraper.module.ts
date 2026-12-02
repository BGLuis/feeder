import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AlertsModule } from '../alerts/alerts.module';
import { Article } from '../feeds/entities/article.entity';
import { Source } from '../feeds/entities/source.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import { Webhook } from '../webhooks/entities/webhook.entity';
import { ScraperProcessor } from './scraper.processor';

@Module({
  imports: [
    TypeOrmModule.forFeature([Article, Source, Subscription, Webhook]),
    BullModule.registerQueue({
      name: 'scraper',
    }),
    BullModule.registerQueue({
      name: 'webhooks',
    }),
    BullModule.registerQueue({
      name: 'intelligence',
    }),
    AlertsModule,
  ],
  controllers: [],
  providers: [ScraperProcessor],
})
export class ScraperModule {}
