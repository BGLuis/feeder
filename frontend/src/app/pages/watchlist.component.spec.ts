import { ComponentFixture, TestBed } from '@angular/core/testing';
import { convertToParamMap, ActivatedRoute } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { WatchlistComponent } from './watchlist.component';
import { DiffViewerModalComponent } from './diff-viewer-modal.component';
import { WatchlistService } from '../core/services/watchlist.service';
import { ToastService } from '../core/services/toast.service';

describe('WatchlistComponent & DiffViewerModalComponent', () => {
  let watchlistMock: any;
  let toastMock: any;

  const monitors = [
    {
      id: 'mon-1',
      title: 'Pricing Page',
      url: 'https://example.com/pricing',
      cssSelector: '.price-tier',
      mode: 'NUMBER',
      useBrowser: false,
      checkIntervalMinutes: 60,
      hasUnseenDiff: true,
      lastCheckedAt: '2026-12-02T01:00:00Z',
    },
    {
      id: 'mon-2',
      title: 'Docs Changelog',
      url: 'https://example.com/changelog',
      cssSelector: 'main',
      mode: 'TEXT',
      useBrowser: true,
      checkIntervalMinutes: 1440,
      hasUnseenDiff: false,
      lastCheckedAt: '2026-12-02T01:00:00Z',
    },
  ];

  beforeEach(async () => {
    watchlistMock = {
      getMonitors: vi.fn().mockResolvedValue(monitors),
      createMonitor: vi.fn().mockResolvedValue({ ...monitors[0], id: 'mon-3' }),
      checkNow: vi.fn().mockResolvedValue({ ...monitors[1], hasUnseenDiff: true, changed: true }),
      getDiff: vi.fn().mockResolvedValue({
        monitor: monitors[0],
        snapshots: [
          {
            id: 'snap-1',
            previousText: '$29/mo',
            newText: '$19/mo',
            diffLines: ['-$29/mo', '+$19/mo'],
            detectedAt: '2026-12-02T01:30:00Z',
          },
        ],
      }),
      markSeen: vi.fn().mockResolvedValue({ ...monitors[0], hasUnseenDiff: false }),
      deleteMonitor: vi.fn().mockResolvedValue(undefined),
    };
    toastMock = { success: vi.fn(), info: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [WatchlistComponent],
      providers: [
        provideTranslateService({ lang: 'en' }),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({}) } },
        },
        { provide: WatchlistService, useValue: watchlistMock },
        { provide: ToastService, useValue: toastMock },
      ],
    }).compileComponents();
  });

  it('loads monitors and filters by All / Changed / Unchanged', async () => {
    const fixture: ComponentFixture<WatchlistComponent> =
      TestBed.createComponent(WatchlistComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.filteredMonitors().length).toBe(2);

    component.filter.set('changed');
    expect(component.filteredMonitors().map((m) => m.id)).toEqual(['mon-1']);

    component.filter.set('unchanged');
    expect(component.filteredMonitors().map((m) => m.id)).toEqual(['mon-2']);
  });

  it('renders unified +/- diff lines and emits markSeen in DiffViewerModalComponent', () => {
    const modalFixture = TestBed.createComponent(DiffViewerModalComponent);
    const modal = modalFixture.componentInstance;
    const markSeenSpy = vi.fn();
    modal.markSeen.subscribe(markSeenSpy);

    modalFixture.componentRef.setInput('open', true);
    modalFixture.componentRef.setInput('diffData', {
      monitor: monitors[0] as any,
      snapshots: [
        {
          id: 'snap-1',
          previousText: 'old',
          newText: 'new',
          diffLines: ['-$29/mo', '+$19/mo'],
          detectedAt: '2026-12-02T01:30:00Z',
        },
      ],
    });
    modalFixture.detectChanges();

    const text = (modalFixture.nativeElement as HTMLElement).textContent as string;
    expect(text).toContain('-$29/mo');
    expect(text).toContain('+$19/mo');
    expect(text).toContain('Open page');
    expect(text).toContain('Mark diff as seen');

    expect(modal.lineClass('+$19/mo')).toContain('text-text-accent');
    expect(modal.lineClass('-$29/mo')).toContain('text-text-danger');

    modal.markSeen.emit('mon-1');
    expect(markSeenSpy).toHaveBeenCalledWith('mon-1');
  });
});
