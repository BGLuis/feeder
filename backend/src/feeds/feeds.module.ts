import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { FeedsController } from './feeds.controller';
import { FeedsService } from './feeds.service';
import { FeedsScheduler } from './feeds.scheduler';
import { OpmlService } from './opml.service';
import { ArticleRetentionService } from './article-retention.service';
import { Source } from './entities/source.entity';
import { Subscription } from './entities/subscription.entity';
import { Article } from './entities/article.entity';
import { DeletedArticle } from './entities/deleted-article.entity';
import { UserArticleState } from './entities/user-article-state.entity';
import { CustomFeed } from './entities/custom-feed.entity';
import { Notification } from './entities/notification.entity';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Source,
      Subscription,
      Article,
      DeletedArticle,
      UserArticleState,
      CustomFeed,
      Notification,
    ]),
    BullModule.registerQueue({
      name: 'scraper',
    }),
    AuthModule,
  ],
  controllers: [FeedsController],
  providers: [
    FeedsService,
    FeedsScheduler,
    OpmlService,
    ArticleRetentionService,
  ],
  exports: [FeedsService],
})
export class FeedsModule {}
