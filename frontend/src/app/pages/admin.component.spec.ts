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
      scraper: { waiting: 1, active: 2, completed: 50, failed: 0, delayed: 0 },
      webhooks: { waiting: 0, active: 0, completed: 10, failed: 1, delayed: 0 },
      intelligence: { waiting: 4, active: 1, completed: 99, failed: 0, delayed: 0 },
    },
    recentLogs: ['[INFO] Worker booted', '[INFO] Intelligence processed 99 articles'],
  };

  beforeEach(async () => {
    adminServiceSpy = {
      getOverview: vi.fn().mockResolvedValue(mockOverview),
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
