import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { provideTranslateService } from '@ngx-translate/core';
import { CustomFeedComponent } from './custom-feed.component';
import { DigestDrawerComponent } from './digest-drawer.component';
import { FeedBuilderModalComponent } from './feed-builder-modal.component';
import { FeedsService } from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';
import { ThemeService } from '../core/theme.service';

describe('CustomFeedComponent & DigestDrawerComponent', () => {
  let paramMap$: BehaviorSubject<any>;
  let feedsServiceMock: any;
  let toastMock: any;
  let router: Router;

  beforeEach(async () => {
    paramMap$ = new BehaviorSubject(convertToParamMap({ id: 'cf-1' }));
    feedsServiceMock = {
      getSubscriptions: vi.fn().mockResolvedValue([
        {
          id: 'sub-1',
          customName: 'HN',
          tags: ['tech'],
          source: { id: 'src-1', name: 'Hacker News', url: 'https://news.ycombinator.com' },
        },
      ]),
      getCustomFeeds: vi.fn().mockResolvedValue([
        {
          id: 'cf-1',
          name: 'Engineering Radar',
          color: '#10B981',
          subscriptionIds: ['sub-1'],
          tags: ['tech'],
          matchMode: 'ANY',
          deliveryOverride: 'INHERIT',
          notifyEnabled: true,
          notifyMode: 'DAILY_DIGEST',
          defaultDensity: 'comfortable',
        },
      ]),
      getCustomFeedArticles: vi.fn().mockResolvedValue({
        data: [
          {
            id: 'art-notice',
            kind: 'NOTICE',
            title: 'New updates detected on Changelog',
            url: 'https://example.com/changelog',
            content: 'Page content changed since last check.',
            isRead: false,
            source: { id: 'src-1', name: 'Hacker News' },
          },
          {
            id: 'art-digest',
            kind: 'DIGEST',
            title: 'HN · 2 new items',
            url: 'https://news.ycombinator.com',
            isRead: false,
            isSaved: false,
            batchItems: [
              { title: 'Angular 22 Released', url: 'https://angular.dev/22' },
              { title: 'TypeScript 6 Notes', url: 'https://typescriptlang.org/6' },
            ],
            source: { id: 'src-1', name: 'Hacker News' },
          },
          {
            id: 'art-1',
            kind: 'ARTICLE',
            title: 'Zero-LLM TextRank Summarization',
            url: 'https://example.com/textrank',
            content: 'Fast local algorithms.',
            isRead: false,
            isSaved: false,
            source: { id: 'src-1', name: 'Hacker News' },
          },
        ],
        total: 3,
        page: 1,
        limit: 50,
        totalPages: 1,
      }),
      markRead: vi.fn().mockResolvedValue({ articleId: 'art-digest', isRead: true }),
      toggleSaved: vi.fn().mockResolvedValue({ articleId: 'art-1', isSaved: true }),
      sendFeedback: vi.fn().mockResolvedValue({ articleId: 'art-1', feedback: 'RELEVANT' }),
      createCustomFeed: vi.fn().mockResolvedValue({ id: 'cf-2', name: 'Created Feed' }),
      updateCustomFeed: vi.fn().mockResolvedValue({ id: 'cf-1', name: 'Updated Feed' }),
      deleteCustomFeed: vi.fn().mockResolvedValue(undefined),
    };
    toastMock = { success: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [CustomFeedComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ lang: 'en' }),
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable() } },
        { provide: FeedsService, useValue: feedsServiceMock },
        { provide: ToastService, useValue: toastMock },
        {
          provide: ThemeService,
          useValue: { openInNewTab: signal(true), isDarkMode: signal(false) },
        },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
  });

  it('renders custom feed header, notification badge, source chips, and NOTICE/DIGEST/ARTICLE cards', async () => {
    const fixture: ComponentFixture<CustomFeedComponent> =
      TestBed.createComponent(CustomFeedComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await component.loadFeedAndArticles();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Engineering Radar');
    expect(el.textContent).toContain('Notify: Daily Digest');
    expect(el.textContent).toContain('Edit feed');
    expect(el.textContent).toContain('All sources');
    expect(el.querySelector('app-update-notice-card')).toBeTruthy();
    expect(el.querySelector('app-digest-batch-card')).toBeTruthy();
    expect(el.querySelector('app-article-card')).toBeTruthy();
    expect(el.querySelector('.flex.flex-col.gap-4')).toBeTruthy();

    await component.onFeedbackChange({ article: component.articles()[2], feedback: 'RELEVANT' });
    expect(feedsServiceMock.sendFeedback).toHaveBeenCalledWith('art-1', 'RELEVANT');
  });

  it('opening an article marks it read, and keeps an already read one read', async () => {
    const fixture = TestBed.createComponent(CustomFeedComponent);
    fixture.detectChanges();
    await fixture.componentInstance.loadFeedAndArticles();
    fixture.detectChanges();

    const title = fixture.nativeElement.querySelector('app-article-card h2 a') as HTMLElement;
    title.addEventListener('click', (e) => e.preventDefault());
    for (let i = 0; i < 2; i++) {
      title.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(feedsServiceMock.markRead).toHaveBeenLastCalledWith('art-1', true);
    }
  });

  it('filters digest items and emits markAllRead in DigestDrawerComponent', () => {
    const drawerFixture = TestBed.createComponent(DigestDrawerComponent);
    const drawer = drawerFixture.componentInstance;
    const markAllSpy = vi.fn();
    drawer.markAllRead.subscribe(markAllSpy);

    drawerFixture.componentRef.setInput('open', true);
    drawerFixture.componentRef.setInput('article', {
      id: 'art-digest',
      title: 'HN · 2 new items',
      batchItems: [
        { title: 'Angular 22 Released', url: 'https://angular.dev/22' },
        { title: 'TypeScript 6 Notes', url: 'https://typescriptlang.org/6' },
      ],
      source: { name: 'Hacker News' },
    });
    drawerFixture.detectChanges();

    drawer.searchQuery.set('Angular');
    drawerFixture.detectChanges();

    expect(drawer.filteredItems().length).toBe(1);
    expect((drawerFixture.nativeElement as HTMLElement).textContent).toContain(
      'Mark all 2 as read',
    );

    drawer.onMarkAllRead();
    expect(markAllSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'art-digest' }));
  });

  it('FeedBuilderModalComponent lets user search/select Lucide icon and filter many sources/tags', async () => {
    const modalFixture = TestBed.createComponent(FeedBuilderModalComponent);
    const modal = modalFixture.componentInstance;
    modalFixture.componentRef.setInput('open', true);
    modalFixture.componentRef.setInput('subscriptions', [
      { id: 's1', customName: 'Alpha Tech', tags: ['tech'], source: { id: '1', name: 'Alpha', url: 'https://alpha.example' } },
      { id: 's2', customName: 'Cinema Club', tags: ['movies'], source: { id: '2', name: 'Cinema', url: 'https://cinema.example' } },
    ]);
    modalFixture.componentRef.setInput('availableTags', ['tech', 'movies', 'release-notes']);
    modalFixture.detectChanges();

    modal.iconSearch.set('film');
    modalFixture.detectChanges();
    expect(modal.filteredIcons().some((i) => i.name === 'film')).toBe(true);
    modal.icon.set('film');

    modal.sourceSearch.set('Cinema');
    expect(modal.filteredSubscriptions().length).toBe(1);

    modal.tagSearch.set('movie');
    expect(modal.filteredSuggestedTags()).toEqual(['movies']);

    modal.name = 'Cinema Radar';
    await modal.onSave();

    expect(feedsServiceMock.createCustomFeed).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Cinema Radar',
        icon: 'film',
      }),
    );
  });

  it('sourceChips only includes subscriptions matching custom feed tags and matchMode', async () => {
    feedsServiceMock.getSubscriptions = vi.fn().mockResolvedValue([
      { id: 'sub-anime', customName: 'Anime News', tags: ['anime'], source: { id: 's-anime', name: 'Anime', url: 'https://anime.example' } },
      { id: 'sub-dev', customName: 'Dev Blog', tags: ['tech'], source: { id: 's-dev', name: 'Dev', url: 'https://dev.example' } },
    ]);
    feedsServiceMock.getCustomFeeds = vi.fn().mockResolvedValue([
      {
        id: 'cf-1',
        name: 'Only Anime',
        subscriptionIds: [],
        tags: ['anime'],
        matchMode: 'ANY',
        deliveryOverride: 'INHERIT',
        notifyEnabled: false,
        notifyMode: 'INSTANT',
        defaultDensity: 'comfortable',
      },
    ]);
    feedsServiceMock.getCustomFeedArticles = vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 50, totalPages: 0 });

    const fixture = TestBed.createComponent(CustomFeedComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await component.loadFeedAndArticles();
    fixture.detectChanges();

    const chipNames = component.sourceChips().map((c) => c.name);
    expect(chipNames).toEqual(['Anime News']);
  });
});
