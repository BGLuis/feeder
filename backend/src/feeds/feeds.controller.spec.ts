import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { FeedsController } from './feeds.controller';
import { FeedsService } from './feeds.service';
import { OPML_MAX_BYTES, OpmlService } from './opml.service';

describe('FeedsController', () => {
  let app: INestApplication;
  let controller: FeedsController;
  let service: any;
  let opmlService: any;

  beforeEach(async () => {
    opmlService = {
      exportFeeds: jest.fn().mockResolvedValue({ opml: '<opml/>', omitted: 2 }),
      importFeeds: jest.fn().mockResolvedValue({ imported: 1 }),
    };
    service = {
      subscribe: jest.fn().mockResolvedValue({ id: 'sub-1' }),
      testSource: jest
        .fn()
        .mockResolvedValue({ ok: true, status: 200, latencyMs: 12, items: [] }),
      discoverFeeds: jest
        .fn()
        .mockResolvedValue([{ url: 'https://example.com/feed.xml' }]),
      findAll: jest.fn().mockResolvedValue([]),
      getStats: jest.fn().mockResolvedValue({
        unreadCount: 3,
        savedCount: 1,
        sourcesCount: 2,
        tagsCount: 1,
        perTagCounts: [{ tag: 'tech', count: 5, unreadCount: 3 }],
      }),
      getArticles: jest.fn().mockResolvedValue({ data: [], total: 0 }),
      setArticleRead: jest.fn().mockResolvedValue({ isRead: true }),
      setArticleSaved: jest.fn().mockResolvedValue({ isSaved: true }),
      setArticleFeedback: jest.fn().mockResolvedValue({ feedback: 'RELEVANT' }),
      getCustomFeeds: jest.fn().mockResolvedValue([]),
      createCustomFeed: jest.fn().mockResolvedValue({ id: 'cf-1' }),
      updateCustomFeed: jest.fn().mockResolvedValue({ id: 'cf-1' }),
      deleteCustomFeed: jest.fn().mockResolvedValue({ success: true }),
      getCustomFeedArticles: jest
        .fn()
        .mockResolvedValue({ data: [], total: 0 }),
      getNotifications: jest
        .fn()
        .mockResolvedValue({ data: [], unreadCount: 0, total: 0 }),
      markNotificationRead: jest.fn().mockResolvedValue({ success: true }),
      markAllNotificationsRead: jest
        .fn()
        .mockResolvedValue({ success: true, affected: 0 }),
      updateSubscription: jest.fn().mockResolvedValue({ id: 'sub-1' }),
      refreshSubscription: jest.fn().mockResolvedValue({ success: true }),
      deleteSubscription: jest.fn().mockResolvedValue({ success: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FeedsController],
      providers: [
        { provide: FeedsService, useValue: service },
        { provide: OpmlService, useValue: opmlService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          ctx.switchToHttp().getRequest().user = { id: 'u1' };
          return true;
        },
      })
      .compile();

    controller = module.get<FeedsController>(FeedsController);
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('rejects invalid UUID route parameters with 400 Bad Request', async () => {
    await request(app.getHttpServer())
      .patch('/feeds/not-a-uuid')
      .send({ customName: 'Test' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/feeds/not-a-uuid/refresh')
      .expect(400);

    await request(app.getHttpServer()).delete('/feeds/not-a-uuid').expect(400);

    await request(app.getHttpServer())
      .post('/feeds/articles/not-a-uuid/read')
      .send({ isRead: true })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/feeds/custom/not-a-uuid')
      .send({ name: 'X' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/feeds/notifications/not-a-uuid/read')
      .expect(400);
  });

  it('accepts valid UUID route parameters', async () => {
    const validUuid = '123e4567-e89b-12d3-a456-426614174000';
    await request(app.getHttpServer())
      .patch(`/feeds/${validUuid}`)
      .send({ customName: 'Test' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/feeds/${validUuid}/refresh`)
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/feeds/${validUuid}`)
      .expect(200);
  });

  it('routes /feeds/stats, /feeds/test-source, /feeds/articles/:id/*, /feeds/custom, /feeds/notifications before :id', async () => {
    const validUuid = '123e4567-e89b-12d3-a456-426614174000';

    await request(app.getHttpServer()).get('/feeds/stats').expect(200);
    expect(service.getStats).toHaveBeenCalledWith('u1');

    await request(app.getHttpServer())
      .post('/feeds/test-source')
      .send({ url: 'https://example.com/feed.xml' })
      .expect(201);
    expect(service.testSource).toHaveBeenCalled();

    await request(app.getHttpServer())
      .post(`/feeds/articles/${validUuid}/read`)
      .send({ isRead: true })
      .expect(201);
    expect(service.setArticleRead).toHaveBeenCalledWith('u1', validUuid, true);

    await request(app.getHttpServer())
      .post(`/feeds/articles/${validUuid}/save`)
      .send({ isSaved: true })
      .expect(201);
    expect(service.setArticleSaved).toHaveBeenCalledWith('u1', validUuid, true);

    await request(app.getHttpServer())
      .post(`/feeds/articles/${validUuid}/feedback`)
      .send({ feedback: 'RELEVANT' })
      .expect(201);
    expect(service.setArticleFeedback).toHaveBeenCalledWith(
      'u1',
      validUuid,
      'RELEVANT',
    );

    await request(app.getHttpServer())
      .post(`/feeds/articles/${validUuid}/feedback`)
      .send({ feedback: null })
      .expect(201);
    expect(service.setArticleFeedback).toHaveBeenCalledWith(
      'u1',
      validUuid,
      null,
    );

    await request(app.getHttpServer()).get('/feeds/custom').expect(200);
    expect(service.getCustomFeeds).toHaveBeenCalledWith('u1');

    await request(app.getHttpServer())
      .post('/feeds/custom')
      .send({ name: 'Tech Digest', tags: ['tech'] })
      .expect(201);
    expect(service.createCustomFeed).toHaveBeenCalled();

    await request(app.getHttpServer())
      .get(`/feeds/custom/${validUuid}/articles?view=unread&clustered=true`)
      .expect(200);
    expect(service.getCustomFeedArticles).toHaveBeenCalledWith(
      'u1',
      validUuid,
      expect.objectContaining({ view: 'unread', clustered: true }),
    );

    await request(app.getHttpServer()).get('/feeds/notifications').expect(200);
    expect(service.getNotifications).toHaveBeenCalled();

    await request(app.getHttpServer())
      .post('/feeds/notifications/read-all')
      .expect(201);
    expect(service.markAllNotificationsRead).toHaveBeenCalledWith('u1');

    await request(app.getHttpServer())
      .post(`/feeds/notifications/${validUuid}/read`)
      .expect(201);
    expect(service.markNotificationRead).toHaveBeenCalledWith('u1', validUuid);
  });

  it('discovers the feeds of a public URL and rejects a private one with 400', async () => {
    await request(app.getHttpServer())
      .post('/feeds/discover')
      .send({ url: 'https://example.com/' })
      .expect(201, [{ url: 'https://example.com/feed.xml' }]);
    expect(service.discoverFeeds).toHaveBeenCalledWith('https://example.com/');

    service.discoverFeeds.mockClear();
    for (const url of ['http://10.0.0.1/', 'http://localhost/', undefined]) {
      await request(app.getHttpServer())
        .post('/feeds/discover')
        .send({ url })
        .expect(400);
    }
    expect(service.discoverFeeds).not.toHaveBeenCalled();
  });

  it('delegates subscribe without name and with SelectorsDto aliases (url/imageUrl/date/author)', async () => {
    await request(app.getHttpServer())
      .post('/feeds/subscribe')
      .send({
        url: 'https://example.com/news',
        selectors: {
          item: 'article',
          title: 'h2',
          url: 'a@href',
          imageUrl: 'img@src',
          date: 'time@datetime',
          author: '.author',
        },
      })
      .expect(201);

    expect(service.subscribe).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        url: 'https://example.com/news',
        selectors: expect.objectContaining({
          url: 'a@href',
          imageUrl: 'img@src',
          date: 'time@datetime',
          author: '.author',
        }),
      }),
    );
  });

  it('delegates updateSubscription to service', async () => {
    const req = { user: { id: 'u1' } };
    await controller.updateSubscription(req, 'uuid-1', {
      customName: 'Test',
    });
    expect(service.updateSubscription).toHaveBeenCalledWith('u1', 'uuid-1', {
      customName: 'Test',
    });
  });

  it('delegates refreshSubscription to service', async () => {
    const req = { user: { id: 'u1' } };
    await controller.refreshSubscription(req, 'uuid-1');
    expect(service.refreshSubscription).toHaveBeenCalledWith('u1', 'uuid-1');
  });

  it('delegates deleteSubscription to service', async () => {
    const req = { user: { id: 'u1' } };
    await controller.deleteSubscription(req, 'uuid-1');
    expect(service.deleteSubscription).toHaveBeenCalledWith('u1', 'uuid-1');
  });

  it('downloads the OPML file and tells how many feeds were left out', async () => {
    const res = await request(app.getHttpServer())
      .get('/feeds/opml')
      .expect(200)
      .expect('Content-Type', 'text/x-opml; charset=utf-8')
      .expect('Content-Disposition', /attachment; filename=".+\.opml"/)
      .expect('X-Feeds-Omitted', '2');

    expect(opmlService.exportFeeds).toHaveBeenCalledWith('u1');
    expect(res.text ?? res.body.toString()).toBe('<opml/>');
  });

  it('imports the uploaded OPML file', async () => {
    await request(app.getHttpServer())
      .post('/feeds/opml')
      .attach('file', Buffer.from('<opml/>'), 'feeds.opml')
      .expect(201);

    expect(opmlService.importFeeds).toHaveBeenCalledWith(
      'u1',
      Buffer.from('<opml/>'),
    );
  });

  it('answers 413 to an OPML file over the cap and 400 to none, importing nothing', async () => {
    await request(app.getHttpServer())
      .post('/feeds/opml')
      .attach('file', Buffer.alloc(OPML_MAX_BYTES + 1), 'big.opml')
      .expect(413);
    await request(app.getHttpServer()).post('/feeds/opml').expect(400);

    expect(opmlService.importFeeds).not.toHaveBeenCalled();
  });
});
