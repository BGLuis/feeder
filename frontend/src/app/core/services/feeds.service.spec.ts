import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { FeedsService } from './feeds.service';

describe('FeedsService', () => {
  let service: FeedsService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [FeedsService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(FeedsService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('should fetch subscriptions', async () => {
    const mockFeeds = [{ id: '1', url: 'https://example.com' }];
    const promise = service.getSubscriptions();

    const req = httpTesting.expectOne('/api/feeds');
    expect(req.request.method).toBe('GET');
    req.flush(mockFeeds);

    const result = await promise;
    expect(result).toEqual(mockFeeds as any);
  });

  it('should propagate 500 error on fetch failure', async () => {
    const promise = service.getSubscriptions();
    const req = httpTesting.expectOne('/api/feeds');
    req.flush('Server Error', { status: 500, statusText: 'Internal Server Error' });

    try {
      await promise;
      expect(true).toBe(false);
    } catch (error: any) {
      expect(error.status).toBe(500);
    }
  });

  it('should discover the feeds of a URL', async () => {
    const promise = service.discoverFeeds('https://example.com');

    const req = httpTesting.expectOne('/api/feeds/discover');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ url: 'https://example.com' });
    req.flush([{ url: 'https://example.com/feed.xml' }]);

    expect(await promise).toEqual([{ url: 'https://example.com/feed.xml' }]);
  });

  it('should give up on a discovery the API never answers', async () => {
    vi.useFakeTimers();
    try {
      const outcome = service.discoverFeeds('https://example.com').catch((err) => err.name);
      const req = httpTesting.expectOne('/api/feeds/discover');
      await vi.advanceTimersByTimeAsync(15_000);

      expect(await outcome).toBe('TimeoutError');
      expect(req.cancelled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should fetch stats and update stats signal', async () => {
    const mockStats = {
      unreadCount: 12,
      savedCount: 3,
      sourcesCount: 5,
      tagsCount: 2,
      perTagCounts: [{ tag: 'tech', count: 5, unreadCount: 12 }],
    };
    const p = service.getStats();
    const req = httpTesting.expectOne('/api/feeds/stats');
    expect(req.request.method).toBe('GET');
    req.flush(mockStats);

    const res = await p;
    expect(res).toEqual(mockStats);
    expect(service.stats()).toEqual(mockStats);
  });

  it('should sync read, saved, and feedback states', async () => {
    const p1 = service.markRead('a1', true);
    const r1 = httpTesting.expectOne('/api/feeds/articles/a1/read');
    expect(r1.request.method).toBe('POST');
    expect(r1.request.body).toEqual({ isRead: true });
    r1.flush({ articleId: 'a1', isRead: true, isSaved: false, feedback: null });
    await p1;

    const p2 = service.toggleSaved('a1', true);
    const r2 = httpTesting.expectOne('/api/feeds/articles/a1/save');
    expect(r2.request.method).toBe('POST');
    expect(r2.request.body).toEqual({ isSaved: true });
    r2.flush({ articleId: 'a1', isRead: true, isSaved: true, feedback: null });
    await p2;

    const p3 = service.sendFeedback('a1', 'RELEVANT');
    const r3 = httpTesting.expectOne('/api/feeds/articles/a1/feedback');
    expect(r3.request.method).toBe('POST');
    expect(r3.request.body).toEqual({ feedback: 'RELEVANT' });
    r3.flush({ articleId: 'a1', isRead: true, isSaved: true, feedback: 'RELEVANT' });
    await p3;
  });

  it('refreshes the stats once after a burst of read/saved changes', async () => {
    vi.useFakeTimers();
    try {
      const changes = [
        service.markRead('a1', true),
        service.toggleSaved('a2', true),
        service.markAllRead({ tag: 'tech', before: '2026-01-02T00:00:00.000Z' }),
      ];
      httpTesting.expectOne('/api/feeds/articles/a1/read').flush({});
      httpTesting.expectOne('/api/feeds/articles/a2/save').flush({});
      const markAll = httpTesting.expectOne('/api/feeds/articles/mark-read');
      expect(markAll.request.body).toEqual({ tag: 'tech', before: '2026-01-02T00:00:00.000Z' });
      markAll.flush({ success: true });
      await Promise.all(changes);

      httpTesting.expectNone('/api/feeds/stats');
      await vi.advanceTimersByTimeAsync(500);
      httpTesting.expectOne('/api/feeds/stats').flush({ unreadCount: 7 });
      await vi.advanceTimersByTimeAsync(0);
      expect(service.stats()?.unreadCount).toBe(7);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should support testSource and custom feeds CRUD + notifications', async () => {
    const testPromise = service.testSource({ url: 'https://example.com/feed.xml', type: 'RSS' });
    const reqTest = httpTesting.expectOne('/api/feeds/test-source');
    expect(reqTest.request.method).toBe('POST');
    reqTest.flush({ ok: true, status: 200, latencyMs: 42, items: [] });
    expect((await testPromise).ok).toBe(true);

    const cfPromise = service.createCustomFeed({ name: 'AI', tags: ['ai'] });
    const reqCf = httpTesting.expectOne('/api/feeds/custom');
    expect(reqCf.request.method).toBe('POST');
    reqCf.flush({
      id: 'cf-1',
      name: 'AI',
      tags: ['ai'],
      matchMode: 'ANY',
      deliveryOverride: 'INHERIT',
      notifyEnabled: false,
      notifyMode: 'INSTANT',
      defaultDensity: 'comfortable',
    });
    const created = await cfPromise;
    expect(created.id).toBe('cf-1');
    expect(service.customFeeds().length).toBe(1);

    const artPromise = service.getCustomFeedArticles('cf-1', { view: 'unread', page: 1, limit: 10 });
    const reqArt = httpTesting.expectOne('/api/feeds/custom/cf-1/articles?view=unread&page=1&limit=10');
    expect(reqArt.request.method).toBe('GET');
    reqArt.flush({ data: [], total: 0, page: 1, limit: 10, totalPages: 1 });
    await artPromise;

    const notifPromise = service.getNotifications({ unreadOnly: true });
    const reqNotif = httpTesting.expectOne('/api/feeds/notifications?unreadOnly=true');
    reqNotif.flush({ data: [], unreadCount: 4, total: 4 });
    await notifPromise;
    expect(service.unreadNotificationsCount()).toBe(4);

    const readAllPromise = service.markAllNotificationsRead();
    const reqReadAll = httpTesting.expectOne('/api/feeds/notifications/read-all');
    expect(reqReadAll.request.method).toBe('POST');
    reqReadAll.flush({ success: true, affected: 4 });
    await readAllPromise;
    expect(service.unreadNotificationsCount()).toBe(0);
  });
});
