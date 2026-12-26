import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReaderComponent } from './reader.component';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { FeedsService } from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';
import enJson from '../../../public/i18n/en.json';

describe('ReaderComponent', () => {
  let component: ReaderComponent;
  let fixture: ComponentFixture<ReaderComponent>;
  let feedsServiceSpy: any;
  let toastSpy: any;

  beforeEach(async () => {
    window.matchMedia = (() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;

    class MockIntersectionObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
      clear: () => undefined,
    });

    feedsServiceSpy = {
      getTags: vi.fn().mockResolvedValue(['tech', 'news']),
      markRead: vi.fn().mockResolvedValue({ articleId: 'art-1', isRead: true, isSaved: false, feedback: null }),
      toggleSaved: vi.fn().mockResolvedValue({ articleId: 'art-1', isRead: false, isSaved: true, feedback: null }),
      sendFeedback: vi.fn().mockResolvedValue({ articleId: 'art-1', isRead: false, isSaved: false, feedback: 'RELEVANT' }),
      getArticles: vi.fn().mockResolvedValue({
        data: [
          {
            id: 'art-1',
            title: 'Initial Article',
            link: 'https://example.com/1',
            publishedAt: new Date().toISOString(),
          },
        ],
        total: 1,
        page: 1,
        totalPages: 1,
      }),
    };

    toastSpy = {
      error: vi.fn(),
      success: vi.fn(),
      info: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ReaderComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ lang: 'en' }),
        { provide: FeedsService, useValue: feedsServiceSpy },
        { provide: ToastService, useValue: toastSpy },
      ],
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');

    fixture = TestBed.createComponent(ReaderComponent);
    component = fixture.componentInstance;
  });

  it('should render articles on success', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.articles().length).toBe(1);
    expect(component.error()).toBeNull();
  });

  it('should render error alert and no empty state on initial load failure', async () => {
    feedsServiceSpy.getArticles = vi.fn().mockRejectedValue(new Error('failed to load'));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.articles().length).toBe(0);
    expect(component.error()).toBe('failed to load');

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-alert')).toBeTruthy();
    expect(compiled.textContent).toContain('failed to load');
    expect(compiled.querySelector('app-empty-state')).toBeFalsy();
  });

  it('should call getArticles again when clicking retry', async () => {
    feedsServiceSpy.getArticles = vi
      .fn()
      .mockRejectedValueOnce(new Error('failed to load'))
      .mockResolvedValueOnce({
        data: [
          {
            id: 'art-retry',
            title: 'Retry Article',
            link: 'https://example.com/retry',
            publishedAt: new Date().toISOString(),
          },
        ],
        total: 1,
        page: 1,
        totalPages: 1,
      });

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const retryBtn = compiled.querySelector('app-alert button') as HTMLElement;
    expect(retryBtn).toBeTruthy();
    retryBtn.click();

    await fixture.whenStable();
    fixture.detectChanges();

    expect(feedsServiceSpy.getArticles).toHaveBeenCalledTimes(2);
    expect(component.articles().length).toBe(1);
    expect(component.error()).toBeNull();
  });

  it('renders each search result once under a single group, in the order received', async () => {
    const day = 86400000;
    const result = (id: string, daysAgo: number) => ({
      id,
      title: id,
      url: `https://example.com/${id}`,
      publishedAt: new Date(Date.now() - daysAgo * day).toISOString(),
    });
    feedsServiceSpy.getArticles = vi.fn().mockResolvedValue({
      data: [result('best', 20), result('second', 0), result('third', 20), result('fourth', 0)],
      total: 4,
      page: 1,
      totalPages: 1,
    });
    component.searchQuery.set('term');

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect([...compiled.querySelectorAll('section > h2')].map((h) => h.textContent?.trim())).toEqual([
      'Search results',
    ]);
    expect(component.visibleGroups().flatMap((g) => g.items.map((a) => a.id))).toEqual([
      'best',
      'second',
      'third',
      'fourth',
    ]);
    expect(compiled.querySelectorAll('app-article-card')).toHaveLength(4);
  });

  it('should drop out-of-order response and keep second query articles', async () => {
    let resolveFirst!: (val: any) => void;
    let resolveSecond!: (val: any) => void;

    const firstPromise = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    const secondPromise = new Promise((resolve) => {
      resolveSecond = resolve;
    });

    feedsServiceSpy.getArticles = vi
      .fn()
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    // ngOnInit triggers first request
    fixture.detectChanges();

    // Trigger second request before first resolves
    const p2 = component.loadArticles(true);

    // Resolve second request first
    resolveSecond({
      data: [{ id: 'second-query-article', title: 'Second', link: 'https://example.com/2', publishedAt: new Date().toISOString() }],
      total: 1,
      page: 1,
      totalPages: 1,
    });
    await p2;

    expect(component.articles().length).toBe(1);
    expect(component.articles()[0].id).toBe('second-query-article');

    // Resolve first request later (out of order)
    resolveFirst({
      data: [{ id: 'first-query-article', title: 'First', link: 'https://example.com/1', publishedAt: new Date().toISOString() }],
      total: 1,
      page: 1,
      totalPages: 1,
    });
    await fixture.whenStable();

    // First response must be dropped because it is stale
    expect(component.articles().length).toBe(1);
    expect(component.articles()[0].id).toBe('second-query-article');
  });

  it('renders For You tab, Group similar toggle, Digest card, and Notice card (no item list)', async () => {
    feedsServiceSpy.getArticles = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'dig-1',
          kind: 'DIGEST',
          title: 'Daily · 2 new items',
          url: 'https://example.com',
          publishedAt: new Date().toISOString(),
          source: { id: 's1', name: 'Daily' },
          batchItems: [
            { title: 'Batch A', url: 'https://example.com/a' },
            { title: 'Batch B', url: 'https://example.com/b' },
          ],
        },
        {
          id: 'not-1',
          kind: 'NOTICE',
          title: 'New updates detected on Changelog',
          url: 'https://changelog.example.com',
          publishedAt: new Date().toISOString(),
          source: { id: 's2', name: 'Changelog' },
        },
      ],
      total: 2,
      page: 1,
      totalPages: 1,
    });

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('For You');
    expect(text).toContain('Group similar');
    expect(text).toContain('Trending');
    expect(fixture.nativeElement.querySelector('app-digest-batch-card')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-update-notice-card')).toBeTruthy();
    expect(text).toContain('Notice only · no items parsed');
  });
});
