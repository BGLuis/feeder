import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AdminComponent } from './admin.component';
import { AdminService } from '../core/services/admin.service';
import { ToastService } from '../core/services/toast.service';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import enJson from '../../../public/i18n/en.json';

describe('AdminComponent', () => {
  let fixture: ComponentFixture<AdminComponent>;
  let adminServiceSpy: {
    getOverview: ReturnType<typeof vi.fn>;
    getFailingSources: ReturnType<typeof vi.fn>;
    fetchAll: ReturnType<typeof vi.fn>;
    pruneDormantSources: ReturnType<typeof vi.fn>;
  };
  let toastSpy: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  const mockOverview = {
    db: { status: 'connected', latencyMs: 3.4 },
    redis: { status: 'ready' },
    totalArticles: 420,
    totalSources: 15,
    activeSourcesCount: 12,
    dormantSourcesCount: 3,
    queues: {
      scraper: { waiting: 11, active: 2, completed: 50, failed: 7, delayed: 0 },
      webhooks: { waiting: 6, active: 5, completed: 10, failed: 1, delayed: 0 },
      intelligence: { waiting: 4, active: 1, completed: 99, failed: 8, delayed: 0 },
    },
    recentLogs: ['[INFO] Worker booted', '[INFO] Intelligence processed 99 articles'],
  };

  const mockFailing = [
    {
      id: 'src-1',
      name: 'Broken Feed',
      url: 'https://broken.example/rss',
      type: 'RSS',
      isPrivate: false,
      lastError: 'Feed https://broken.example/rss responded 500',
      lastErrorAt: '2026-01-01T10:00:00.000Z',
      consecutiveMisses: 3,
      nextFetchAt: null,
      subscriberCount: 4,
    },
    {
      id: 'src-2',
      name: null,
      url: null,
      type: 'API',
      isPrivate: true,
      lastError: null,
      lastErrorAt: '2026-01-01T09:00:00.000Z',
      consecutiveMisses: 1,
      nextFetchAt: null,
      subscriberCount: 1,
    },
  ];

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
  };

  beforeEach(async () => {
    adminServiceSpy = {
      getOverview: vi.fn().mockResolvedValue(mockOverview),
      getFailingSources: vi.fn().mockResolvedValue(mockFailing),
      fetchAll: vi.fn().mockResolvedValue({ queuedCount: 12 }),
      pruneDormantSources: vi.fn().mockResolvedValue({ deletedCount: 3 }),
    };
    toastSpy = { success: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [AdminComponent],
      providers: [
        provideTranslateService({ lang: 'en' }),
        { provide: AdminService, useValue: adminServiceSpy },
        { provide: ToastService, useValue: toastSpy },
      ],
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');

    fixture = TestBed.createComponent(AdminComponent);
  });

  it('renders real overview stats, ML & NLP queue, dormant count, and logs', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('3.4ms');
    expect(text).toContain('420 articles stored');
    expect(text).toContain('ML & NLP');
    expect(text).toContain('99 jobs completed');
    expect(text).toContain('Dormant sources skipped (0 subscribers)');
    expect(text).toContain('Worker booted');
  });

  it('renders the queue counts returned by the overview', async () => {
    const text = await render();

    expect(text).toContain('Active / Waiting 5 / 6');
    expect(text).toContain('Waiting / Failed 11 / 7');
    expect(text).toContain('Waiting / Failed 4 / 8');
  });

  it('renders the failing sources, and a private one without its details', async () => {
    const text = await render();

    expect(text).toContain('Broken Feed');
    expect(text).toContain('Feed https://broken.example/rss responded 500');
    expect(text).toContain('Fetches in a row without new articles: 3');
    expect(text).toContain('Subscribers: 4');
    expect(text).toContain('Private source');
    expect(text).toContain('src-2');
  });

  it('shows a loading state, then an empty one when nothing is failing', async () => {
    let resolve!: (value: unknown[]) => void;
    adminServiceSpy.getFailingSources.mockReturnValue(new Promise((r) => (resolve = r)));

    expect(await render()).not.toContain('No source is failing right now.');
    expect(fixture.nativeElement.querySelector('app-skeleton')).not.toBeNull();

    resolve([]);
    expect(await render()).toContain('No source is failing right now.');
    expect(fixture.nativeElement.querySelector('app-skeleton')).toBeNull();
  });

  it('keeps the overview when the failing sources cannot be loaded, and retries', async () => {
    adminServiceSpy.getFailingSources.mockRejectedValueOnce(new Error('boom'));

    const failed = await render();
    expect(failed).toContain('Failed to load failing sources');
    expect(failed).toContain('420 articles stored');

    const retry = fixture.nativeElement.querySelector('app-alert app-button') as HTMLElement;
    retry.click();
    expect(await render()).toContain('Broken Feed');
  });

  it('wires Fetch all sources now and Prune dormant sources', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    await fixture.componentInstance.fetchAllSources();
    expect(adminServiceSpy.fetchAll).toHaveBeenCalled();
    expect(toastSpy.success).toHaveBeenCalled();

    await fixture.componentInstance.pruneDormantSources();
    expect(adminServiceSpy.pruneDormantSources).toHaveBeenCalled();
    expect(adminServiceSpy.getOverview).toHaveBeenCalledTimes(3);
  });
});
