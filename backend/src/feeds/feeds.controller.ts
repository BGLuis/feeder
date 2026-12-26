import {
  BadRequestException,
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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { FeedsService } from './feeds.service';
import { OPML_MAX_BYTES, OpmlService } from './opml.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Public } from '../auth/public.decorator';
import {
  CreateCustomFeedDto,
  DiscoverFeedsDto,
  ImportArticleStatesDto,
  ListArticlesQueryDto,
  ListNotificationsQueryDto,
  MarkArticlesReadDto,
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
  constructor(
    private readonly feedsService: FeedsService,
    private readonly opmlService: OpmlService,
  ) {}

  @Post('subscribe')
  async subscribe(@Request() req: any, @Body() body: SubscribeDto) {
    return this.feedsService.subscribe(req.user.id, body);
  }

  @Post('test-source')
  async testSource(@Body() body: TestSourceDto) {
    return this.feedsService.testSource(body);
  }

  @Post('discover')
  async discover(@Body() body: DiscoverFeedsDto) {
    return this.feedsService.discoverFeeds(body.url);
  }

  @Public()
  @Get('favicon')
  async getFavicon(@Query('url') url: string, @Res() res: Response) {
    if (!url || !url.trim()) {
      throw new BadRequestException('url query parameter is required');
    }
    const asset = await this.feedsService.getFavicon(url.trim());
    if (!asset) {
      return res.status(404).end();
    }
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Cache-Control', 'public, max-age=43200');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return res.status(200).send(asset.buffer);
  }

  @Get()
  async getFeeds(@Request() req: any) {
    return this.feedsService.findAll(req.user.id);
  }

  @Get('opml')
  async exportOpml(
    @Request() req: { user: { id: string } },
    @Res() res: Response,
  ) {
    const { opml, omitted } = await this.opmlService.exportFeeds(req.user.id);
    res.setHeader('Content-Type', 'text/x-opml; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="feeder-subscriptions.opml"',
    );
    res.setHeader('X-Feeds-Omitted', omitted);
    return res.send(opml);
  }

  @Post('opml')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: OPML_MAX_BYTES, files: 1 } }),
  )
  async importOpml(
    @Request() req: { user: { id: string } },
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    if (!file) {
      throw new BadRequestException('An OPML file is required');
    }
    return this.opmlService.importFeeds(req.user.id, file.buffer);
  }

  @Get('stats')
  async getStats(@Request() req: any) {
    return this.feedsService.getStats(req.user.id);
  }

  @Get('unread-counts')
  async getUnreadCounts(@Request() req: any) {
    return this.feedsService.getUnreadCounts(req.user.id);
  }

  @Get('articles')
  async getArticles(@Request() req: any, @Query() query: ListArticlesQueryDto) {
    return this.feedsService.getArticles(req.user.id, query);
  }

  @Post('articles/mark-read')
  async markArticlesRead(
    @Request() req: any,
    @Body() body: MarkArticlesReadDto,
  ) {
    return this.feedsService.markArticlesRead(req.user.id, body);
  }

  @Post('articles/state/import')
  async importArticleStates(
    @Request() req: any,
    @Body() body: ImportArticleStatesDto,
  ) {
    return this.feedsService.importArticleStates(req.user.id, body);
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
