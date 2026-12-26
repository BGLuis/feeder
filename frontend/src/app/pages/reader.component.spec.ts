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
});
