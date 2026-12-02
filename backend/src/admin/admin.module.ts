import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { AuthModule } from '../auth/auth.module';
import { Article } from '../feeds/entities/article.entity';
import { Source } from '../feeds/entities/source.entity';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Source, Article]),
    BullModule.registerQueue(
      { name: 'scraper' },
      { name: 'webhooks' },
      { name: 'intelligence' },
    ),
    AuthModule,
  ],
  controllers: [AdminController],
  providers: [
    AdminService,
    {
      provide: 'ADMIN_REDIS_CLIENT',
      useFactory: (configService: ConfigService) => {
        const client = new Redis({
          host: configService.get<string>('REDIS_HOST', 'localhost'),
          port: configService.get<number>('REDIS_PORT', 6379),
          password: configService.get<string>('REDIS_PASSWORD') || undefined,
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
          lazyConnect: true,
        });
        client.on('error', () => {});
        return client;
      },
      inject: [ConfigService],
    },
  ],
})
export class AdminModule {}
