import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { WatchlistService } from './watchlist.service';
import { AlertsService } from './alerts.service';
import { IntelligenceService } from './intelligence.service';
import { AdminService } from './admin.service';

describe('V2 Domain Services', () => {
  let httpTesting: HttpTestingController;
  let watchlist: WatchlistService;
  let alerts: AlertsService;
  let intelligence: IntelligenceService;
  let admin: AdminService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        WatchlistService,
        AlertsService,
        IntelligenceService,
        AdminService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    watchlist = TestBed.inject(WatchlistService);
    alerts = TestBed.inject(AlertsService);
    intelligence = TestBed.inject(IntelligenceService);
    admin = TestBed.inject(AdminService);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('WatchlistService manages monitors and unseenCount', async () => {
    const p1 = watchlist.getMonitors();
    const r1 = httpTesting.expectOne('/api/watchlist');
    r1.flush([
      {
        id: 'm1',
        title: 'Pricing',
        url: 'https://example.com/pricing',
        cssSelector: '.price',
        mode: 'NUMBER',
        useBrowser: false,
        checkIntervalMinutes: 60,
        hasUnseenDiff: true,
      },
    ]);
    await p1;
    expect(watchlist.unseenCount()).toBe(1);

    const p2 = watchlist.markSeen('m1');
    const r2 = httpTesting.expectOne('/api/watchlist/m1/mark-seen');
    expect(r2.request.method).toBe('POST');
    r2.flush({ id: 'm1', hasUnseenDiff: false });
    await p2;
    expect(watchlist.unseenCount()).toBe(0);
  });

  it('AlertsService manages compound alert rules and dry-run testing', async () => {
    const p1 = alerts.getRules();
    const r1 = httpTesting.expectOne('/api/alerts');
    r1.flush([
      {
        id: 'ar1',
        name: 'CVE Rule',
        isActive: true,
        scopeType: 'ALL',
        matchMode: 'ALL',
        conditions: [{ field: 'title', operator: 'contains', value: 'CVE' }],
        notifyInApp: true,
        matchCount: 2,
      },
    ]);
    await p1;
    expect(alerts.activeRulesCount()).toBe(1);

    const pTest = alerts.testRule({
      scopeType: 'ALL',
      matchMode: 'ALL',
      conditions: [{ field: 'title', operator: 'contains', value: 'CVE' }],
    });
    const rTest = httpTesting.expectOne('/api/alerts/test');
    expect(rTest.request.method).toBe('POST');
    rTest.flush({ matchCount: 3, samples: [] });
    expect((await pTest).matchCount).toBe(3);
  });

  it('IntelligenceService fetches trending, clusters, model status, and resets model', async () => {
    const pTrend = intelligence.getTrending();
    const rTrend = httpTesting.expectOne('/api/intelligence/trending');
    rTrend.flush([{ term: 'rust', zScore: 4.1, burstMultiplier: 3.2, sourcesCount: 4, windowHours: 24 }]);
    expect((await pTrend)[0].term).toBe('rust');

    const pCluster = intelligence.getCluster('c1');
    const rCluster = httpTesting.expectOne('/api/intelligence/clusters/c1');
    rCluster.flush({ clusterId: 'c1', representativeArticleId: 'a1', topicLabel: 'Topic', articleCount: 2, sourceNames: ['A', 'B'], articles: [] });
    expect((await pCluster).articleCount).toBe(2);

    const pStatus = intelligence.getModelStatus();
    const rStatus = httpTesting.expectOne('/api/intelligence/model-status');
    rStatus.flush({ relevantCount: 10, clickbaitCount: 4, isActive: true });
    expect((await pStatus).isActive).toBe(true);

    const pReset = intelligence.resetModel();
    const rReset = httpTesting.expectOne('/api/intelligence/model-reset');
    expect(rReset.request.method).toBe('POST');
    rReset.flush({ reset: true, success: true });
    expect((await pReset).reset).toBe(true);
  });

  it('AdminService fetches overview and failing sources, triggers fetch-all, and prunes dormant sources', async () => {
    const pOv = admin.getOverview();
    const rOv = httpTesting.expectOne('/api/admin/overview');
    rOv.flush({
      db: { status: 'ok', latencyMs: 2 },
      redis: { status: 'ok' },
      totalArticles: 100,
      totalSources: 10,
      activeSourcesCount: 8,
      dormantSourcesCount: 2,
      queues: {
        scraper: { waiting: 0, active: 0, completed: 5, failed: 0, delayed: 0 },
        webhooks: { waiting: 0, active: 0, completed: 2, failed: 0, delayed: 0 },
        intelligence: { waiting: 1, active: 0, completed: 20, failed: 0, delayed: 0 },
      },
      recentLogs: ['INFO ready'],
    });
    expect((await pOv).dormantSourcesCount).toBe(2);

    const pFailing = admin.getFailingSources();
    const rFailing = httpTesting.expectOne('/api/admin/sources/failing');
    expect(rFailing.request.method).toBe('GET');
    rFailing.flush([{ id: 'src-1' }]);
    expect((await pFailing)[0].id).toBe('src-1');

    const pFetch = admin.fetchAll();
    const rFetch = httpTesting.expectOne('/api/admin/fetch-all');
    expect(rFetch.request.method).toBe('POST');
    rFetch.flush({ queuedCount: 8 });
    expect((await pFetch).queuedCount).toBe(8);

    const pPrune = admin.pruneDormantSources();
    const rPrune = httpTesting.expectOne('/api/admin/dormant-sources');
    expect(rPrune.request.method).toBe('DELETE');
    rPrune.flush({ deletedCount: 2 });
    expect((await pPrune).deletedCount).toBe(2);
  });
});
