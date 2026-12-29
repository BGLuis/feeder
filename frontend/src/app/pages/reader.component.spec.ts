import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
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
  let stored: Record<string, string>;
  let observeSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    window.matchMedia = (() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;

    observeSpy = vi.fn();
    class MockIntersectionObserver {
      observe = observeSpy;
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    stored = {};
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored[key] ?? null,
      setItem: (key: string, value: string) => {
        stored[key] = value;
      },
      removeItem: (key: string) => {
        delete stored[key];
      },
      clear: () => undefined,
    });

    feedsServiceSpy = {
      getTags: vi.fn().mockResolvedValue(['tech', 'news']),
      markRead: vi.fn().mockResolvedValue({ articleId: 'art-1', isRead: true, isSaved: false, feedback: null }),
      toggleSaved: vi.fn().mockResolvedValue({ articleId: 'art-1', isRead: false, isSaved: true, feedback: null }),
      sendFeedback: vi.fn().mockResolvedValue({ articleId: 'art-1', isRead: false, isSaved: false, feedback: 'RELEVANT' }),
      stats: signal(null),
      importArticleStates: vi.fn().mockResolvedValue({ success: true }),
      markAllRead: vi.fn().mockResolvedValue({ success: true }),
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

  describe('keyboard shortcuts', () => {
    const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
    const items = (...ids: string[]) =>
      ids.map((id) => ({ id, title: `Title ${id}`, url: `https://example.com/${id}`, publishedAt: at(0) }));

    let scrolled: string[];

    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    const load = async (data: unknown[], totalPages = 1) => {
      feedsServiceSpy.getArticles.mockResolvedValue({ data, total: data.length, page: 1, totalPages });
      await settle();
    };

    const press = async (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      await settle();
      return event;
    };

    const root = () => fixture.nativeElement as HTMLElement;
    const selectedCards = () =>
      [...root().querySelectorAll('[aria-current="true"]')].map((card) => card.getAttribute('aria-label'));

    beforeEach(() => {
      scrolled = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        scrolled.push(this.getAttribute('aria-label') ?? '');
      };
    });

    afterEach(() => {
      fixture.destroy();
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });

    it('j twice then m marks the second article read', async () => {
      await load(items('a', 'b', 'c'));

      await press('j');
      await press('j');
      await press('m');

      expect(feedsServiceSpy.markRead).toHaveBeenCalledExactlyOnceWith('b', true);
      expect(component.isRead('b')).toBe(true);
      await press('m');
      expect(component.isRead('b')).toBe(false);
    });

    it('s saves the selected article, and does nothing on a notice, which has no save action', async () => {
      const [article, notice] = items('a', 'n');
      await load([article, { ...notice, kind: 'NOTICE' }]);

      await press('j');
      await press('s');
      await press('j');
      await press('s');

      expect(feedsServiceSpy.toggleSaved).toHaveBeenCalledExactlyOnceWith('a', true);
    });

    it('selects, focuses and scrolls to one card at a time, across day groups, and stops at both ends', async () => {
      const [a, b] = items('a', 'b');
      await load([a, { ...b, publishedAt: at(3) }]);
      expect(selectedCards()).toEqual([]);

      await press('k');
      expect(selectedCards()).toEqual([]);

      await press('j');
      await press('k');
      expect(selectedCards()).toEqual(['Title a']);

      await press('j');
      await press('j');
      expect(selectedCards()).toEqual(['Title b']);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Title b');
      expect(scrolled.at(-1)).toBe('Title b');
    });

    it('typing in the search field does not move the selection', async () => {
      await load(items('a', 'b'));
      await press('j');

      await press('/');
      const field = root().querySelector('app-search-field input') as HTMLInputElement;
      expect(document.activeElement).toBe(field);

      for (const key of ['j', 'm', 's', 'o', '?']) {
        expect((await press(key, {}, field)).defaultPrevented).toBe(false);
      }

      expect(selectedCards()).toEqual(['Title a']);
      expect(document.activeElement).toBe(field);
      expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();
      expect(feedsServiceSpy.toggleSaved).not.toHaveBeenCalled();
      expect(component.helpOpen()).toBe(false);
    });

    it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])(
      'leaves browser shortcuts alone: %o',
      async (modifier) => {
        await load(items('a', 'b'));
        await press('j');

        for (const key of ['j', 'm', 's', 'o', '?']) {
          expect((await press(key, modifier)).defaultPrevented).toBe(false);
        }

        expect(selectedCards()).toEqual(['Title a']);
        expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();
        expect(feedsServiceSpy.toggleSaved).not.toHaveBeenCalled();
      },
    );

    it('a held key moves the selection but does not flip read and saved back and forth', async () => {
      await load(items('a', 'b'));
      await press('j');
      await press('j', { repeat: true });
      expect(selectedCards()).toEqual(['Title b']);

      await press('m', { repeat: true });
      await press('s', { repeat: true });
      expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();
      expect(feedsServiceSpy.toggleSaved).not.toHaveBeenCalled();
    });

    it('ignores a key that something else already handled', async () => {
      await load(items('a'));
      const event = new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true });
      event.preventDefault();
      document.body.dispatchEvent(event);
      await settle();
      expect(selectedCards()).toEqual([]);
    });

    it('? lists every shortcut, the list ignores keys behind the help, and Escape closes it', async () => {
      await load(items('a', 'b'));
      await press('j');

      await press('?', { shiftKey: true });
      const dialog = root().querySelector('[role="dialog"]');
      expect([...dialog!.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual([
        'j', 'k', 'o', 'm', 's', '/', '?',
      ]);

      await press('j');
      await press('m');
      await press('/');
      expect(document.activeElement?.tagName).not.toBe('INPUT');
      expect(selectedCards()).toEqual(['Title a']);
      expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();

      await press('Escape');
      expect(root().querySelector('[role="dialog"]')).toBeNull();
      await press('j');
      expect(selectedCards()).toEqual(['Title b']);
    });

    describe('o', () => {
      let opened: string[];
      const recordOpen = (e: Event) => {
        const link = (e.target as Element).closest('a');
        if (!link) return;
        e.preventDefault();
        opened.push(link.href);
      };

      beforeEach(() => {
        opened = [];
        document.addEventListener('click', recordOpen);
      });
      afterEach(() => document.removeEventListener('click', recordOpen));

      it.each(['NEWS', 'NOTICE'])('opens the link of a %s and marks it read', async (kind) => {
        await load([{ ...items('a')[0], kind }]);
        await press('j');
        await press('o');

        expect(opened).toEqual(['https://example.com/a']);
        expect(feedsServiceSpy.markRead).toHaveBeenCalledExactlyOnceWith('a', true);
      });

      it('leaves an already read article read, without a request that says otherwise', async () => {
        await load([{ ...items('a')[0], isRead: true }]);
        await press('j');
        await press('o');

        expect(opened).toEqual(['https://example.com/a']);
        expect(component.isRead('a')).toBe(true);
        expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();
      });

      it('leaves the article unread when the server refuses the change', async () => {
        feedsServiceSpy.markRead.mockRejectedValue(new Error('500'));
        await load(items('a'));
        await press('j');
        await press('o');
        await settle();

        expect(component.isRead('a')).toBe(false);
      });

      it('opens the item list of a digest, as its button does', async () => {
        await load([
          { ...items('d')[0], kind: 'DIGEST', batchItems: [{ title: 'Item', url: 'https://example.com/item' }] },
        ]);
        await press('j');
        await press('o');

        expect(component.digestPreview()?.id).toBe('d');
        expect(opened).toEqual([]);

        await press('/');
        const field = root().querySelector('[role="dialog"] app-search-field input');
        expect(field).toBeTruthy();
        expect(document.activeElement).toBe(field);
      });
    });

    it('in the unread view, m hands the selection to the next article and j goes on from there', async () => {
      component.view.set('unread');
      await load(items('a', 'b', 'c', 'd'));
      await press('j');
      await press('j');

      await press('m');
      expect(selectedCards()).toEqual(['Title c']);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Title c');

      await press('j');
      expect(selectedCards()).toEqual(['Title d']);

      await press('m');
      expect(selectedCards()).toEqual(['Title c']);
    });

    it('keeps the selected article when the list changes around it', async () => {
      await load(items('a', 'b'));
      await press('j');
      await press('j');

      component.articles.set(items('new', 'a', 'b') as any);
      await settle();
      expect(selectedCards()).toEqual(['Title b']);
    });

    it('acts on the card that has the focus, when Tab or a click left the selected one', async () => {
      await load(items('a', 'b', 'c'));
      await press('j');
      const save = root().querySelectorAll('app-article-card')[1].querySelector('button') as HTMLElement;
      save.focus();

      await press('m', {}, save);
      expect(feedsServiceSpy.markRead).toHaveBeenCalledExactlyOnceWith('b', true);
      expect(selectedCards()).toEqual(['Title b']);
      expect(document.activeElement).toBe(save);

      await press('j', {}, save);
      expect(selectedCards()).toEqual(['Title c']);
    });

    it('loses no step when j is pressed faster than the page renders', async () => {
      await load(items('a', 'b', 'c', 'd'));
      await press('j');

      for (let i = 0; i < 2; i++) {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
      }
      await settle();
      expect(selectedCards()).toEqual(['Title c']);
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Title c');
    });

    it('is not trapped by an article that the next page repeats', async () => {
      await load(items('a', 'b'), 2);
      feedsServiceSpy.getArticles.mockResolvedValue({ data: items('b', 'c'), total: 3, page: 2, totalPages: 2 });
      await component.loadArticles();
      await settle();

      for (let i = 0; i < 3; i++) await press('j');
      expect(selectedCards()).toEqual(['Title c']);
    });

    it('j on the last loaded article asks for the next page', async () => {
      await load(items('a'), 2);
      await press('j');
      feedsServiceSpy.getArticles.mockResolvedValue({ data: items('b'), total: 2, page: 2, totalPages: 2 });

      await press('j');
      expect(feedsServiceSpy.getArticles).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));

      await press('j');
      expect(selectedCards()).toEqual(['Title b']);
    });

    it.each([
      ['fails', () => Promise.reject(new Error('429'))],
      ['adds nothing', () => Promise.resolve({ data: [], total: 1, page: 2, totalPages: 9 })],
    ])('a held j at the end of the list does not repeat the request when the page %s', async (_, answer) => {
      await load(items('a'), 9);
      await press('j');
      feedsServiceSpy.getArticles.mockClear();
      feedsServiceSpy.getArticles.mockImplementation(answer);

      await press('j');
      for (let i = 0; i < 5; i++) await press('j', { repeat: true });
      expect(feedsServiceSpy.getArticles).toHaveBeenCalledTimes(1);

      await press('j');
      expect(feedsServiceSpy.getArticles).toHaveBeenCalledTimes(2);
    });

    it('a held j goes on through the pages', async () => {
      feedsServiceSpy.getArticles.mockImplementation(async ({ page }: { page: number }) => ({
        data: items(`${page}-1`, `${page}-2`),
        total: 6,
        page,
        totalPages: 3,
      }));
      await settle();
      await press('j');
      for (let i = 0; i < 7; i++) await press('j', { repeat: true });
      expect(selectedCards()).toEqual(['Title 3-2']);
    });

    it('j on the last article does not ask for a page that is already loading', async () => {
      await load(items('a'), 2);
      await press('j');
      feedsServiceSpy.getArticles.mockClear();
      feedsServiceSpy.getArticles.mockReturnValue(new Promise(() => undefined));

      await press('j');
      await press('j');
      expect(feedsServiceSpy.getArticles).toHaveBeenCalledTimes(1);
    });

    it.each<[string, () => unknown]>([
      ['tag', () => component.selectTag('tech')],
      [
        'search',
        () => {
          component.onSearch('keyboards');
          return vi.waitFor(() => expect(feedsServiceSpy.getArticles).toHaveBeenCalledTimes(2));
        },
      ],
      ['view the server filters', () => component.setView('saved')],
      ['view filtered here', () => component.setView('all')],
      ['trending filter', () => component.toggleTrending()],
    ])('a new %s starts without a selection, so no key acts on a card out of sight', async (_, change) => {
      component.view.set('unread');
      await load(items('a', 'b', 'c'));
      await press('j');
      await press('j');

      await load(items('a', 'b', 'c').map((item) => ({ ...item, isSaved: true })));
      await change();
      await settle();

      expect(component.visibleGroups()[0].items.length).toBe(3);
      expect(selectedCards()).toEqual([]);
      await press('m');
      expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();
      await press('j');
      expect(selectedCards()).toEqual(['Title a']);
    });

    it('a held j crosses the pages again after a refresh cut the list to the first one', async () => {
      toastSpy.promise = vi.fn((work: Promise<unknown>) => work);
      feedsServiceSpy.getArticles.mockImplementation(async ({ page }: { page: number }) => ({
        data: items(`${page}-1`, `${page}-2`),
        total: 4,
        page,
        totalPages: 2,
      }));
      const holdToTheEnd = async () => {
        await press('j');
        for (let i = 0; i < 5; i++) await press('j', { repeat: true });
      };
      await settle();
      await holdToTheEnd();
      expect(selectedCards()).toEqual(['Title 2-2']);

      await component.refresh(true);
      await settle();
      for (let i = 0; i < 5; i++) await press('k', { repeat: i > 0 });
      await holdToTheEnd();
      expect(selectedCards()).toEqual(['Title 2-2']);
    });

    it.each([
      ['is beyond the first page', items('a', 'b')],
      ['was read on another device', items('a', 'b', 'c').map((item) => ({ ...item, isRead: item.id === 'c' }))],
    ])('a refresh drops the selection when the article %s', async (_, refreshed) => {
      component.view.set('unread');
      await load(items('a', 'b', 'c', 'd'));
      for (let i = 0; i < 3; i++) await press('j');
      expect(selectedCards()).toEqual(['Title c']);

      toastSpy.promise = vi.fn((work: Promise<unknown>) => work);
      feedsServiceSpy.getArticles.mockResolvedValue({ data: refreshed, total: 4, page: 1, totalPages: 2 });
      await component.refresh(true);
      await settle();
      expect(selectedCards()).toEqual([]);

      await press('m');
      expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();
      await press('j');
      expect(selectedCards()).toEqual(['Title a']);
    });

    it('trending topics that arrive late drop a selection made on the unfiltered list', async () => {
      component.trendingOnly.set(true);
      await load(items('a', 'b', 'c'));
      await press('j');
      await press('j');

      (component as any).intelligenceService = { getTrending: async () => [{ term: 'Title c', burstMultiplier: 2 }] };
      await component.loadTrending();
      await settle();
      expect(component.visibleGroups().flatMap((g) => g.items).map((a) => a.id)).toEqual(['c']);
      expect(selectedCards()).toEqual([]);
    });

    it('keeps the selection when the same query is refreshed', async () => {
      await load(items('a', 'b'));
      await press('j');
      await press('j');

      toastSpy.promise = vi.fn((work: Promise<unknown>) => work);
      feedsServiceSpy.getArticles.mockResolvedValue({ data: items('new', 'a', 'b'), total: 3, page: 1, totalPages: 1 });
      await component.refresh(true);
      await settle();
      expect(selectedCards()).toEqual(['Title b']);
    });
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

  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  describe('flags left in localStorage by older versions', () => {
    const readId = '6f1f7a3e-8a44-4a0e-9a53-0d6f7f1f2a10';
    const savedId = '6f1f7a3e-8a44-4a0e-9a53-0d6f7f1f2a11';

    it('are sent once, before the first articles are requested, and then removed', async () => {
      stored['feeder_read_articles'] = JSON.stringify([readId]);
      stored['feeder_saved_articles'] = JSON.stringify([savedId]);

      await settle();

      expect(feedsServiceSpy.importArticleStates).toHaveBeenCalledExactlyOnceWith([readId], [savedId]);
      expect(stored).toEqual({});
      expect(feedsServiceSpy.importArticleStates.mock.invocationCallOrder[0]).toBeLessThan(
        feedsServiceSpy.getArticles.mock.invocationCallOrder[0],
      );

      TestBed.createComponent(ReaderComponent).detectChanges();
      expect(feedsServiceSpy.importArticleStates).toHaveBeenCalledTimes(1);
    });

    it('stay for the next load when the upload fails, and the articles still load', async () => {
      stored['feeder_read_articles'] = JSON.stringify([readId]);
      feedsServiceSpy.importArticleStates.mockRejectedValue(new Error('offline'));

      await settle();

      await vi.waitFor(() => expect(component.articles().length).toBe(1));
      expect(stored['feeder_read_articles']).toBe(JSON.stringify([readId]));
    });

    it('drops what the API would reject instead of failing on every load', async () => {
      stored['feeder_read_articles'] = JSON.stringify(['art-1', 7, null, readId]);
      stored['feeder_saved_articles'] = '{corrupt';

      await settle();

      expect(feedsServiceSpy.importArticleStates).toHaveBeenCalledExactlyOnceWith([readId], []);
      expect(stored).toEqual({});
    });

    it('are removed without a request when nothing in them is usable', async () => {
      stored['feeder_read_articles'] = '{"a":1}';

      await settle();

      expect(feedsServiceSpy.importArticleStates).not.toHaveBeenCalled();
      expect(stored).toEqual({});
    });
  });

  it('shows an article as unread again after another device marked it unread', async () => {
    const article = { id: 'art-1', title: 'A', publishedAt: new Date().toISOString() };
    const response = (isRead: boolean) => ({
      data: [{ ...article, isRead, isSaved: isRead }],
      total: 1,
      page: 1,
      totalPages: 1,
    });
    feedsServiceSpy.getArticles = vi
      .fn()
      .mockResolvedValueOnce(response(true))
      .mockResolvedValueOnce(response(false));

    await settle();
    expect(component.isRead('art-1')).toBe(true);
    expect(component.isSaved('art-1')).toBe(true);

    await component.loadArticles(true);
    expect(component.isRead('art-1')).toBe(false);
    expect(component.isSaved('art-1')).toBe(false);
  });

  it('takes the unread counter from the server, not from the loaded page', async () => {
    feedsServiceSpy.stats.set({ unreadCount: 137 });
    await settle();
    expect(fixture.nativeElement.textContent).toContain('137 unread');
  });

  it('counts at least the unread articles listed when the server total is outdated', async () => {
    feedsServiceSpy.stats.set({ unreadCount: 0 });
    await settle();
    expect(fixture.nativeElement.textContent).toContain('1 unread');
  });

  it('keeps an article read when a list requested before the change arrives after it', async () => {
    await settle();
    let confirmRead!: () => void;
    feedsServiceSpy.markRead.mockReturnValue(new Promise<void>((resolve) => (confirmRead = resolve)));

    component.markRead(component.articles()[0]);
    await component.loadArticles(true);
    confirmRead();
    await settle();

    expect(component.isRead('art-1')).toBe(true);
  });

  describe('quick changes to the same article', () => {
    let requests: { value: boolean; resolve: () => void; reject: (e: Error) => void }[];
    const send = (_id: string, value: boolean) =>
      new Promise<void>((resolve, reject) => requests.push({ value, resolve, reject }));

    beforeEach(async () => {
      requests = [];
      feedsServiceSpy.markRead = vi.fn().mockImplementation(send);
      feedsServiceSpy.toggleSaved = vi.fn().mockImplementation(send);
      await settle();
    });

    it('reach the server one at a time, in order, and the last click stays on screen', async () => {
      const [article] = component.articles();
      component.toggleRead(article);
      component.toggleRead(article);
      expect(requests.map((r) => r.value)).toEqual([true]);
      expect(component.isRead('art-1')).toBe(false);

      requests[0].resolve();
      await vi.waitFor(() => expect(requests.map((r) => r.value)).toEqual([true, false]));
      expect(component.isRead('art-1')).toBe(false);

      requests[1].resolve();
      await settle();
      expect(component.isRead('art-1')).toBe(false);
      expect(requests.length).toBe(2);
    });

    it('undoing a save before it was stored ends unsaved without showing it saved again', async () => {
      component.toggleSaved(component.articles()[0]);
      toastSpy.info.mock.calls[0][1].action.run();
      expect(component.isSaved('art-1')).toBe(false);

      requests[0].resolve();
      await vi.waitFor(() => expect(requests.map((r) => r.value)).toEqual([true, false]));
      expect(component.isSaved('art-1')).toBe(false);
    });

    it('a failure falls back to what the server has', async () => {
      const [article] = component.articles();
      component.toggleRead(article);
      component.toggleRead(article);
      requests[0].resolve();
      await vi.waitFor(() => expect(requests.length).toBe(2));

      requests[1].reject(new Error('offline'));
      await settle();
      expect(component.isRead('art-1')).toBe(true);
    });

    it('a failed change that asked for the current value leaves it alone', async () => {
      component.toggleSaved(component.articles()[0]);
      requests[0].resolve();
      await fixture.whenStable();
      component.toggleSaved(component.articles()[0]);
      requests[1].resolve();
      await fixture.whenStable();

      toastSpy.info.mock.calls[0][1].action.run();
      requests[2].reject(new Error('offline'));
      await settle();
      expect(component.isSaved('art-1')).toBe(false);
    });

    it('are stored before "mark all as read" is sent, so none of them lands after it', async () => {
      const [article] = component.articles();
      component.toggleRead(article);
      component.toggleRead(article);
      const markAll = component.markAllRead();

      requests[0].resolve();
      await vi.waitFor(() => expect(requests.length).toBe(2));
      expect(feedsServiceSpy.markAllRead).not.toHaveBeenCalled();
      requests[1].resolve();
      await markAll;
      expect(feedsServiceSpy.markAllRead).toHaveBeenCalledTimes(1);
    });

    it('a failure of an older change does not undo a newer one', async () => {
      const [article] = component.articles();
      component.toggleRead(article);
      component.toggleRead(article);
      component.toggleRead(article);
      component.toggleRead(article);
      requests[0].reject(new Error('offline'));
      await vi.waitFor(() => expect(requests.map((r) => r.value)).toEqual([true, false]));
      requests[1].resolve();
      await settle();
      expect(component.isRead('art-1')).toBe(false);
    });

    it('a list that arrives while a change is being saved, or was requested before it was, does not undo it', async () => {
      component.markRead(component.articles()[0]);
      await component.loadArticles(true);
      expect(component.isRead('art-1')).toBe(true);

      const stale = await feedsServiceSpy.getArticles();
      let answer!: (value: unknown) => void;
      feedsServiceSpy.getArticles.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const load = component.loadArticles(true);
      requests[0].resolve();
      await fixture.whenStable();
      answer(stale);
      await load;
      expect(component.isRead('art-1')).toBe(true);
    });
  });

  it('going back from Unread to All reloads, so read articles are listed again', async () => {
    await settle();
    component.setView('unread');
    await settle();
    component.setView('all');
    await settle();
    expect(feedsServiceSpy.getArticles).toHaveBeenLastCalledWith(
      expect.objectContaining({ view: 'all', page: 1 }),
    );
  });

  it('counts the unread articles of the selected tag, and offers nothing to mark when it has none', async () => {
    feedsServiceSpy.stats.set({
      unreadCount: 137,
      perTagCounts: [
        { tag: 'tech', count: 9, unreadCount: 0 },
        { tag: 'news', count: 200, unreadCount: 137 },
      ],
    });
    feedsServiceSpy.getArticles.mockResolvedValue({
      data: [{ id: 'art-1', title: 'A', isRead: true }],
      total: 1,
      page: 1,
      totalPages: 1,
    });
    await settle();
    component.selectTag('tech');
    await settle();

    expect(fixture.nativeElement.textContent).toContain('You are all caught up');
    await component.markAllRead();
    expect(feedsServiceSpy.markAllRead).not.toHaveBeenCalled();

    component.selectTag('news');
    await settle();
    expect(fixture.nativeElement.textContent).toContain('137 unread');
  });

  it('a manual refresh that answers after another tag was selected does not replace its list', async () => {
    await settle();
    toastSpy.promise = vi.fn().mockImplementation((work: Promise<unknown>) => work);
    const listOf = (id: string) => ({ data: [{ id, title: id }], total: 1, page: 1, totalPages: 1 });
    let answer!: (list: unknown) => void;
    feedsServiceSpy.getArticles = vi
      .fn()
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue(listOf('tech'));

    const refresh = component.refresh(true);
    component.selectTag('tech');
    await settle();
    answer(listOf('any'));
    await refresh;

    expect(component.articles().map((a) => a.id)).toEqual(['tech']);
  });

  it('turning Trending on drops the tag and reloads, so the list matches the filter', async () => {
    await settle();
    component.selectTag('tech');
    await settle();

    component.toggleTrending();
    await settle();

    expect(component.selectedTag()).toBeNull();
    expect(feedsServiceSpy.getArticles).toHaveBeenLastCalledWith(
      expect.objectContaining({ tag: undefined }),
    );
  });

  it('opening an already read article does not mark it unread', async () => {
    feedsServiceSpy.getArticles.mockResolvedValue({
      data: [{ id: 'art-1', title: 'A', url: 'https://example.com/1', isRead: true }],
      total: 1,
      page: 1,
      totalPages: 1,
    });
    await settle();

    const title = fixture.nativeElement.querySelector('app-article-card h2 a') as HTMLElement;
    title.addEventListener('click', (e) => e.preventDefault());
    title.click();

    expect(component.isRead('art-1')).toBe(true);
    expect(feedsServiceSpy.markRead).not.toHaveBeenCalled();
  });

  describe('mark all as read', () => {
    const button = () =>
      [...(fixture.nativeElement as HTMLElement).querySelectorAll('app-button')].find((b) =>
        b.textContent?.includes('Mark all as read'),
      ) as HTMLElement | undefined;

    it('sends the active tag, covers every listed article and reloads', async () => {
      const inTheFuture = new Date(Date.now() + 60_000).toISOString();
      feedsServiceSpy.stats.set({ unreadCount: 3 });
      feedsServiceSpy.getArticles.mockResolvedValue({
        data: [{ id: 'art-1', title: 'A', publishedAt: inTheFuture }],
        total: 1,
        page: 1,
        totalPages: 1,
      });
      await settle();
      component.selectTag('tech');
      await settle();
      feedsServiceSpy.getArticles.mockClear();

      button()!.click();
      await settle();

      expect(feedsServiceSpy.markAllRead).toHaveBeenCalledExactlyOnceWith({
        tag: 'tech',
        before: inTheFuture,
      });
      expect(feedsServiceSpy.getArticles).toHaveBeenCalledTimes(1);
    });

    it('marks up to the newest listed article, so what arrived after the list was loaded stays unread', async () => {
      const listOf = (...dates: (string | null)[]) => ({
        data: dates.map((publishedAt, i) => ({ id: `art-${i}`, title: 'A', publishedAt })),
        total: dates.length,
        page: 1,
        totalPages: 1,
      });
      const newest = '2026-01-03T10:00:00.000Z';
      feedsServiceSpy.getArticles.mockResolvedValue(listOf(null, '2026-01-01T10:00:00.000Z', newest));
      await settle();

      await component.markAllRead();
      expect(feedsServiceSpy.markAllRead).toHaveBeenLastCalledWith({ tag: undefined, before: newest });

      // The server marks undated articles whatever the date is.
      feedsServiceSpy.getArticles.mockResolvedValue(listOf(null));
      await component.loadArticles(true);
      await component.markAllRead();
      expect(feedsServiceSpy.markAllRead).toHaveBeenLastCalledWith({
        tag: undefined,
        before: '1970-01-01T00:00:00.000Z',
      });
    });

    it('is disabled when the list is empty, and the header still tells what is unread elsewhere', async () => {
      feedsServiceSpy.stats.set({ unreadCount: 3, perTagCounts: [] });
      feedsServiceSpy.getArticles.mockResolvedValue({ data: [], total: 0, page: 1, totalPages: 0 });
      await settle();

      expect(button()!.querySelector('button')!.disabled).toBe(true);
      await component.markAllRead();
      expect(feedsServiceSpy.markAllRead).not.toHaveBeenCalled();
      expect(fixture.nativeElement.textContent).toContain('3 unread');
    });

    it('is not offered when the list is narrowed by something the server would not apply', async () => {
      await settle();
      expect(button()).toBeTruthy();

      component.searchQuery.set('angular');
      fixture.detectChanges();
      expect(button()).toBeUndefined();

      component.searchQuery.set('');
      component.setView('saved');
      await settle();
      expect(button()).toBeUndefined();
    });

    describe('when another tag is selected before it finishes', () => {
      const listOf = (id: string, isRead = false) => ({
        data: [{ id, title: id, isRead }],
        total: 1,
        page: 1,
        totalPages: 1,
      });
      let confirmRead!: () => void;

      beforeEach(async () => {
        feedsServiceSpy.stats.set({
          unreadCount: 40,
          perTagCounts: [{ tag: 'tech', count: 9, unreadCount: 5 }],
        });
        feedsServiceSpy.getArticles = vi
          .fn()
          .mockImplementation(async ({ tag }) => listOf(tag ?? 'any'));
        feedsServiceSpy.markRead = vi
          .fn()
          .mockReturnValue(new Promise<void>((resolve) => (confirmRead = resolve)));
        await settle();
        component.selectTag('tech');
        await settle();
      });

      it('still marks only the tag it was pressed on, and leaves the new list and counter right', async () => {
        component.markRead(component.articles()[0]);
        const markAll = component.markAllRead();
        component.selectAllNews();
        await settle();
        confirmRead();
        await markAll;
        await settle();

        expect(feedsServiceSpy.markAllRead).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ tag: 'tech' }),
        );
        expect(toastSpy.success).toHaveBeenCalledWith('Articles marked as read', {
          description: 'tech',
        });
        expect(component.articles().map((a) => a.id)).toEqual(['any']);
        expect(fixture.nativeElement.textContent).toContain('40 unread');
      });

      it('does not end the loading of the new list when it fails', async () => {
        let fail!: (e: Error) => void;
        feedsServiceSpy.markAllRead.mockReturnValue(new Promise((_, reject) => (fail = reject)));
        const markAll = component.markAllRead();
        let answer!: (list: unknown) => void;
        feedsServiceSpy.getArticles.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        component.selectAllNews();

        fail(new Error('500'));
        await markAll;
        expect(component.loading()).toBe(true);

        answer(listOf('any'));
        await settle();
        expect(component.loading()).toBe(false);
        expect(component.articles().map((a) => a.id)).toEqual(['any']);
      });
    });

    it('watches the end of the list again after a failure, because reaching it meanwhile was ignored', async () => {
      feedsServiceSpy.markAllRead.mockRejectedValue(new Error('500'));
      await settle();
      let loadingWhenWatched: boolean | undefined;
      observeSpy.mockClear();
      observeSpy.mockImplementation(() => (loadingWhenWatched = component.loading()));

      await component.markAllRead();

      expect(observeSpy).toHaveBeenCalledTimes(1);
      expect(loadingWhenWatched).toBe(false);
    });

    it('is disabled while no list was loaded, since there is nothing the user could have seen', async () => {
      feedsServiceSpy.stats.set({
        unreadCount: 90,
        perTagCounts: [{ tag: 'tech', count: 9, unreadCount: 9 }],
      });
      const list = await feedsServiceSpy.getArticles();
      feedsServiceSpy.getArticles = vi.fn().mockRejectedValue(new Error('offline'));
      const disabled = () => button()!.querySelector('button')!.disabled;

      await settle();
      expect(disabled()).toBe(true);
      await component.markAllRead();

      feedsServiceSpy.getArticles.mockResolvedValueOnce(list);
      await component.loadArticles();
      fixture.detectChanges();
      expect(disabled()).toBe(false);

      feedsServiceSpy.getArticles.mockResolvedValueOnce(list);
      await component.loadArticles(true);
      fixture.detectChanges();
      expect(disabled()).toBe(false);

      component.selectTag('tech');
      await settle();
      expect(disabled()).toBe(true);
      await component.markAllRead();

      expect(feedsServiceSpy.markAllRead).not.toHaveBeenCalled();
      expect(toastSpy.success).not.toHaveBeenCalled();
    });

    it('is disabled when a failed refresh replaced the first list request', async () => {
      feedsServiceSpy.stats.set({ unreadCount: 90, perTagCounts: [] });
      feedsServiceSpy.getArticles = vi
        .fn()
        .mockReturnValueOnce(new Promise(() => {}))
        .mockRejectedValue(new Error('offline'));
      toastSpy.promise = vi.fn((request: Promise<number>) => request.catch(() => 0));
      await settle();

      await component.refresh(true);
      fixture.detectChanges();

      expect(component.loading()).toBe(false);
      expect(button()!.querySelector('button')!.disabled).toBe(true);
    });

    it('keeps the list and reports the error when the request fails', async () => {
      feedsServiceSpy.markAllRead.mockRejectedValue(new Error('500'));
      await settle();

      await component.markAllRead();

      expect(toastSpy.error).toHaveBeenCalled();
      expect(component.loading()).toBe(false);
      expect(component.articles().length).toBe(1);
      expect(component.isRead('art-1')).toBe(false);
    });
  });

  describe('scrolling the unread view', () => {
    let unreadOnServer: string[];

    beforeEach(() => {
      unreadOnServer = Array.from({ length: 50 }, (_, i) => `art-${i}`);
      feedsServiceSpy.markRead = vi.fn().mockImplementation(async (id: string) => {
        unreadOnServer = unreadOnServer.filter((other) => other !== id);
      });
      feedsServiceSpy.getArticles = vi.fn().mockImplementation(async ({ page, limit }) => ({
        data: unreadOnServer
          .slice((page - 1) * limit, page * limit)
          .map((id) => ({ id, title: id, isRead: false })),
        total: unreadOnServer.length,
        page,
        totalPages: Math.ceil(unreadOnServer.length / limit),
      }));
      component.view.set('unread');
    });

    it('skips no article when some were read since the last page', async () => {
      await settle();
      for (const article of component.articles().slice(0, 5)) component.markRead(article);
      await fixture.whenStable();

      while (component.hasMore()) await component.loadArticles();

      const ids = component.articles().map((a) => a.id);
      expect(ids).toEqual(Array.from({ length: 50 }, (_, i) => `art-${i}`));
    });

    it('skips no article when some are read while the next page is on its way', async () => {
      await settle();
      const list = feedsServiceSpy.getArticles.getMockImplementation();
      feedsServiceSpy.getArticles.mockImplementationOnce(async (query: unknown) => {
        for (const article of component.articles().slice(0, 2)) component.markRead(article);
        return list(query);
      });

      while (component.hasMore()) await component.loadArticles();

      const ids = component.articles().map((a) => a.id);
      expect(ids).toEqual(Array.from({ length: 50 }, (_, i) => `art-${i}`));
    });

    it('skips no article when the server stores the reads later than the next page is needed', async () => {
      await settle();
      const store = feedsServiceSpy.markRead.getMockImplementation();
      const answers: (() => void)[] = [];
      feedsServiceSpy.markRead.mockImplementation(async (id: string) => {
        await new Promise<void>((resolve) => answers.push(resolve));
        await store(id);
      });
      for (const article of component.articles().slice(0, 2)) component.markRead(article);
      const list = feedsServiceSpy.getArticles.getMockImplementation();
      feedsServiceSpy.getArticles.mockImplementation(async (query: { page: number }) => {
        if (query.page === 2) {
          answers.splice(0).forEach((answer) => answer());
          await new Promise((resolve) => setTimeout(resolve));
        }
        return list(query);
      });
      setTimeout(() => answers.splice(0).forEach((answer) => answer()), 50);

      while (component.hasMore()) await component.loadArticles();

      const ids = component.articles().map((a) => a.id);
      expect(ids).toEqual(Array.from({ length: 50 }, (_, i) => `art-${i}`));
    });

    it('skips no article in the saved view when some were unsaved', async () => {
      feedsServiceSpy.toggleSaved = feedsServiceSpy.markRead;
      const list = feedsServiceSpy.getArticles.getMockImplementation();
      feedsServiceSpy.getArticles.mockImplementation(async (query: unknown) => {
        const res = await list(query);
        return { ...res, data: res.data.map((a: object) => ({ ...a, isSaved: true })) };
      });
      component.view.set('saved');
      await settle();
      for (const article of component.articles().slice(0, 5)) component.toggleSaved(article);
      await fixture.whenStable();

      while (component.hasMore()) await component.loadArticles();

      const ids = component.articles().map((a) => a.id);
      expect(ids).toEqual(Array.from({ length: 50 }, (_, i) => `art-${i}`));
    });

    it('watches the end of the list again when a page brought few new articles', async () => {
      await settle();
      component.markRead(component.articles()[0]);
      await fixture.whenStable();
      observeSpy.mockClear();

      await component.loadArticles();

      expect(component.articles().length).toBe(21);
      expect(observeSpy).toHaveBeenCalled();
    });

    it('loads the next articles once every loaded one was read', async () => {
      await settle();
      for (const article of component.articles()) component.markRead(article);
      await settle();

      await vi.waitFor(() =>
        expect(component.visibleGroups().flatMap((g) => g.items).map((a) => a.id)[0]).toBe('art-20'),
      );
    });
  });
});
