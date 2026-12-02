import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Article } from '../feeds/entities/article.entity';
import { Subscription } from '../feeds/entities/subscription.entity';
import { UserArticleState } from '../feeds/entities/user-article-state.entity';
import { StoryCluster } from './entities/story-cluster.entity';
import { TrendingTopic } from './entities/trending-topic.entity';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceProcessor } from './intelligence.processor';
import { IntelligenceService } from './intelligence.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StoryCluster,
      TrendingTopic,
      Article,
      UserArticleState,
      Subscription,
    ]),
    BullModule.registerQueue({ name: 'intelligence' }),
    AuthModule,
  ],
  controllers: [IntelligenceController],
  providers: [IntelligenceService, IntelligenceProcessor],
  exports: [IntelligenceService, TypeOrmModule],
})
export class IntelligenceModule {}
