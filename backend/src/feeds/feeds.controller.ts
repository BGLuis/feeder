import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { FeedsService } from './feeds.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CreateCustomFeedDto,
  ListArticlesQueryDto,
  ListNotificationsQueryDto,
  SetArticleFeedbackDto,
  SetArticleReadDto,
  SetArticleSavedDto,
  SubscribeDto,
  TestSourceDto,
  UpdateCustomFeedDto,
  UpdateSubscriptionDto,
} from './dto/feeds.dto';

@UseGuards(JwtAuthGuard)
@Controller('feeds')
export class FeedsController {
  constructor(private readonly feedsService: FeedsService) {}

  @Post('subscribe')
  async subscribe(@Request() req: any, @Body() body: SubscribeDto) {
    return this.feedsService.subscribe(req.user.id, body);
  }

  @Post('test-source')
  async testSource(@Body() body: TestSourceDto) {
    return this.feedsService.testSource(body);
  }

  @Get()
  async getFeeds(@Request() req: any) {
    return this.feedsService.findAll(req.user.id);
  }

  @Get('stats')
  async getStats(@Request() req: any) {
    return this.feedsService.getStats(req.user.id);
  }

  @Get('articles')
  async getArticles(@Request() req: any, @Query() query: ListArticlesQueryDto) {
    return this.feedsService.getArticles(req.user.id, query);
  }

  @Post('articles/:id/read')
  async setArticleRead(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetArticleReadDto,
  ) {
    return this.feedsService.setArticleRead(req.user.id, id, body.isRead);
  }

  @Post('articles/:id/save')
  async setArticleSaved(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetArticleSavedDto,
  ) {
    return this.feedsService.setArticleSaved(req.user.id, id, body.isSaved);
  }

  @Post('articles/:id/feedback')
  async setArticleFeedback(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetArticleFeedbackDto,
  ) {
    return this.feedsService.setArticleFeedback(
      req.user.id,
      id,
      body.feedback ?? null,
    );
  }

  @Get('custom')
  async getCustomFeeds(@Request() req: any) {
    return this.feedsService.getCustomFeeds(req.user.id);
  }

  @Post('custom')
  async createCustomFeed(
    @Request() req: any,
    @Body() body: CreateCustomFeedDto,
  ) {
    return this.feedsService.createCustomFeed(req.user.id, body);
  }

  @Patch('custom/:id')
  async updateCustomFeed(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCustomFeedDto,
  ) {
    return this.feedsService.updateCustomFeed(req.user.id, id, body);
  }

  @Delete('custom/:id')
  async deleteCustomFeed(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.feedsService.deleteCustomFeed(req.user.id, id);
  }

  @Get('custom/:id/articles')
  async getCustomFeedArticles(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListArticlesQueryDto,
  ) {
    return this.feedsService.getCustomFeedArticles(req.user.id, id, query);
  }

  @Get('notifications')
  async getNotifications(
    @Request() req: any,
    @Query() query: ListNotificationsQueryDto,
  ) {
    return this.feedsService.getNotifications(req.user.id, query);
  }

  @Post('notifications/read-all')
  async markAllNotificationsRead(@Request() req: any) {
    return this.feedsService.markAllNotificationsRead(req.user.id);
  }

  @Post('notifications/:id/read')
  async markNotificationRead(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.feedsService.markNotificationRead(req.user.id, id);
  }

  @Patch(':id')
  async updateSubscription(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateSubscriptionDto,
  ) {
    return this.feedsService.updateSubscription(req.user.id, id, body);
  }

  @Post(':id/refresh')
  async refreshSubscription(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.feedsService.refreshSubscription(req.user.id, id);
  }

  @Delete(':id')
  async deleteSubscription(
    @Request() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.feedsService.deleteSubscription(req.user.id, id);
  }
}
