import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { DiscoverComponent } from './discover.component';
import { FeedsService } from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';

describe('DiscoverComponent', () => {
  let component: DiscoverComponent;
  let fixture: ComponentFixture<DiscoverComponent>;
  let feedsServiceMock: any;
  let toastMock: any;
  let router: Router;

  beforeEach(async () => {
    feedsServiceMock = {
      discoverFeeds: vi.fn().mockResolvedValue([]),
      subscribe: vi.fn().mockResolvedValue({ id: 'sub-1' }),
      testSource: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        latencyMs: 85,
        feedTitle: 'Example Engineering',
        items: [
          {
            title: 'Release v2.0',
            url: 'https://example.com/posts/release-v2',
            content: 'Summary text',
          },
        ],
      }),
    };
    toastMock = {
      success: vi.fn(),
      error: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [DiscoverComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ lang: 'en' }),
        { provide: FeedsService, useValue: feedsServiceMock },
        { provide: ToastService, useValue: toastMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DiscoverComponent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture.detectChanges();
  });

  it('renders clean subtitle without Webhook mention and 3 source mode tabs', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).not.toContain('Webhook');
    expect(text).toContain('RSS / Atom');
    expect(text).toContain('HTML Scrape');
    expect(text).toContain('API (JSON)');
    expect(text).toContain('Individual items');
    expect(text).toContain('Batch digest');
    expect(text).toContain('Notice only (no list)');
  });

  it('submits API mode with encrypted headers, body, JSON mapping, optional name, and deliveryMode', async () => {
    component.setSourceType('API');
    component.setApiMethod('POST');
    component.setDeliveryMode('NOTICE');
    component.form.patchValue({
      url: 'https://api.example.com/v1/posts',
      name: '   ',
      apiHeaders: '{"Authorization":"Bearer secret"}',
      apiBody: '{"limit":20}',
      itemsPath: 'data.items',
      idPath: 'id',
      titlePath: 'title',
      urlTemplate: 'https://example.com/p/{{id}}',
      contentPath: 'body',
      imagePath: 'cover',
      datePath: 'createdAt',
    });

    await component.onSubmit();

    expect(feedsServiceMock.subscribe).toHaveBeenCalledWith({
      url: 'https://api.example.com/v1/posts',
      name: undefined,
      type: 'API',
      deliveryMode: 'NOTICE',
      tags: undefined,
      isPrivate: false,
      hideFromTimeline: false,
      selectors: undefined,
      apiConfig: {
        method: 'POST',
        headers: { Authorization: 'Bearer secret' },
        body: { limit: 20 },
        itemsPath: 'data.items',
        idPath: 'id',
        titlePath: 'title',
        urlTemplate: 'https://example.com/p/{{id}}',
        contentPath: 'body',
        imagePath: 'cover',
        datePath: 'createdAt',
      },
    });
  });

  it('subscribes to an RSS feed with the filter the user filled in', async () => {
    component.form.patchValue({ url: 'https://example.com/feed.xml' });
    const filter = fixture.nativeElement.querySelector('app-article-filter-fields') as HTMLElement;
    (filter.querySelector('[role=switch]') as HTMLElement).click();
    const keywords = filter.querySelector('input') as HTMLInputElement;
    keywords.value = 'angular, security';
    keywords.dispatchEvent(new Event('input'));

    await component.onSubmit();

    expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'RSS',
        filterHasImage: true,
        filterKeywords: ['angular', 'security'],
      }),
    );
  });

  it('offers no filter for a delivery mode that lists no single articles', () => {
    component.setDeliveryMode('DIGEST');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-article-filter-fields')).toBeNull();
  });

  it('calls testSource and displays Live preview items', async () => {
    component.form.patchValue({ url: 'https://example.com/feed.xml' });

    await component.onTestSource();
    fixture.detectChanges();

    expect(feedsServiceMock.testSource).toHaveBeenCalledWith({
      url: 'https://example.com/feed.xml',
      type: 'RSS',
      selectors: null,
      apiConfig: null,
    });
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Example Engineering');
    expect(text).toContain('Release v2.0');
  });

  it('has backend-aligned selector templates using url, imageUrl, and @attr', () => {
    const joined = component.selectorTemplates.map((t) => t.code).join('\n');
    expect(joined).toContain('"url":');
    expect(joined).toContain('"imageUrl":');
    expect(joined).toContain('@href');
    expect(joined).toContain('@src');
  });

  describe('feed discovery', () => {
    const SITE = 'https://example.com';
    const POSTS = {
      url: 'https://example.com/feed.xml',
      title: 'Posts',
      type: 'application/rss+xml',
    };
    const COMMENTS = {
      url: 'https://example.com/comments.atom',
      title: 'Comments',
      type: 'application/atom+xml',
    };

    const urlInput = () => fixture.nativeElement.querySelector('#url') as HTMLInputElement;
    const radios = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll('input[name="discovered-feed"]'),
      ) as HTMLInputElement[];
    const text = () => fixture.nativeElement.textContent as string;
    const button = (label: string) =>
      (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[]).find(
        (b) => b.textContent?.includes(label),
      )!;
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };

    function type(url: string) {
      urlInput().value = url;
      urlInput().dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    async function leaveField() {
      urlInput().dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      await settle();
    }

    function deferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((r) => (resolve = r));
      return { promise, resolve };
    }

    it('lists the feeds of the page and subscribes to the one picked', async () => {
      feedsServiceMock.discoverFeeds.mockResolvedValue([POSTS, COMMENTS]);
      type(SITE);
      await leaveField();

      expect(feedsServiceMock.discoverFeeds).toHaveBeenCalledWith(SITE);
      expect(radios().map((r) => r.value)).toEqual([POSTS.url, COMMENTS.url]);
      expect(radios()[0].checked).toBe(true);
      expect(text()).not.toContain('HTML page detected');

      radios()[1].click();
      fixture.detectChanges();
      button('Subscribe Source').click();
      await settle();

      expect(feedsServiceMock.subscribe).toHaveBeenCalledTimes(1);
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: COMMENTS.url, type: 'RSS' }),
      );
    });

    it('previews the picked feed', async () => {
      feedsServiceMock.discoverFeeds.mockResolvedValue([POSTS, COMMENTS]);
      type(SITE);
      await leaveField();
      radios()[1].click();

      await component.onTestSource();

      expect(feedsServiceMock.testSource).toHaveBeenCalledWith(
        expect.objectContaining({ url: COMMENTS.url }),
      );
    });

    it('does not let a late answer replace the feeds of a newer URL', async () => {
      const slow = deferred<unknown[]>();
      feedsServiceMock.discoverFeeds
        .mockReturnValueOnce(slow.promise)
        .mockResolvedValueOnce([COMMENTS]);
      type('https://old.example');
      await leaveField();
      type(SITE);
      await leaveField();

      slow.resolve([POSTS]);
      await settle();

      expect(radios().map((r) => r.value)).toEqual([COMMENTS.url]);
      await component.onSubmit();
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: COMMENTS.url }),
      );
    });

    it('forgets the feeds of the previous URL as soon as the field changes', async () => {
      feedsServiceMock.discoverFeeds.mockResolvedValueOnce([POSTS]);
      type(SITE);
      await leaveField();
      type('https://other.example/feed.xml');

      expect(radios()).toEqual([]);
      await component.onSubmit();
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://other.example/feed.xml' }),
      );
    });

    it('asks once per URL', async () => {
      type(SITE);
      await leaveField();
      await leaveField();
      await component.onTestSource();
      await component.onSubmit();

      expect(feedsServiceMock.discoverFeeds).toHaveBeenCalledTimes(1);
    });

    it('waits for the running discovery when Subscribe is clicked right after typing', async () => {
      const slow = deferred<unknown[]>();
      feedsServiceMock.discoverFeeds.mockReturnValue(slow.promise);
      type(SITE);
      urlInput().focus();

      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      button('Subscribe Source').dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
      button('Subscribe Source').click();
      await settle();
      expect(feedsServiceMock.subscribe).not.toHaveBeenCalled();

      slow.resolve([POSTS, COMMENTS]);
      await settle();
      expect(feedsServiceMock.subscribe).toHaveBeenCalledTimes(1);
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: POSTS.url }),
      );
    });

    it('lets other fields blur on the same click, so a typed tag is kept', () => {
      (fixture.nativeElement.querySelector('#discover-tags-input') as HTMLInputElement).focus();
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      button('Subscribe Source').dispatchEvent(press);
      expect(press.defaultPrevented).toBe(false);
    });

    it('shows nothing extra when the URL already is a feed', async () => {
      feedsServiceMock.discoverFeeds.mockResolvedValue([{ url: SITE }]);
      type(SITE);
      await leaveField();

      expect(radios()).toEqual([]);
      expect(text()).not.toContain('DISCOVER.');
      expect(text()).not.toContain('HTML page detected');
      await component.onSubmit();
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: SITE }),
      );
    });

    it('keeps the offer to scrape when the page has no feed', async () => {
      type(SITE);
      await leaveField();

      expect(text()).toContain('DISCOVER.NOT_FOUND');
      expect(text()).toContain('HTML page detected');
    });

    it('subscribes to the typed URL when the discovery fails', async () => {
      feedsServiceMock.discoverFeeds.mockRejectedValue(new Error('502'));
      type(SITE);
      await leaveField();

      expect(text()).toContain('DISCOVER.FAILED');
      expect(component.error()).toBeNull();
      await component.onSubmit();
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: SITE }),
      );
    });

    it('tries again after a failure, once per action, but never after a success', async () => {
      feedsServiceMock.discoverFeeds
        .mockRejectedValueOnce(new Error('502'))
        .mockRejectedValueOnce(new Error('502'))
        .mockResolvedValue([POSTS]);
      type(SITE);
      await leaveField();
      await settle();
      expect(feedsServiceMock.discoverFeeds).toHaveBeenCalledTimes(1);

      await leaveField();
      await settle();
      expect(feedsServiceMock.discoverFeeds).toHaveBeenCalledTimes(2);

      await component.onSubmit();
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: POSTS.url }),
      );
      await leaveField();
      expect(feedsServiceMock.discoverFeeds).toHaveBeenCalledTimes(3);
    });

    it('does not let a late failure of an older request undo a newer success', async () => {
      let failOld!: (reason: Error) => void;
      feedsServiceMock.discoverFeeds
        .mockReturnValueOnce(new Promise((_, reject) => (failOld = reject)))
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([POSTS]);
      type(SITE);
      await leaveField();
      type('https://other.example');
      await leaveField();
      type(SITE);
      await leaveField();

      failOld(new Error('timeout'));
      await settle();

      expect(radios().map((r) => r.value)).toEqual([POSTS.url]);
    });

    it('keeps the focus of a keyboard user who goes back to the hint', async () => {
      const slow = deferred<unknown[]>();
      feedsServiceMock.discoverFeeds.mockReturnValue(slow.promise);
      type(SITE);
      urlInput().focus();
      const hint = button('HTML page detected');
      hint.focus();
      await settle();

      expect(feedsServiceMock.discoverFeeds).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(hint);

      slow.resolve([POSTS]);
      await settle();
      expect(button('HTML page detected')).toBeUndefined();
      expect(document.activeElement).toBe(urlInput());
    });

    it('does not take the focus from another field when the feeds arrive', async () => {
      const slow = deferred<unknown[]>();
      feedsServiceMock.discoverFeeds.mockReturnValue(slow.promise);
      type(SITE);
      urlInput().focus();
      const tags = fixture.nativeElement.querySelector('#discover-tags-input') as HTMLInputElement;
      tags.focus();
      slow.resolve([POSTS]);
      await settle();

      expect(radios()).toHaveLength(1);
      expect(document.activeElement).toBe(tags);
    });

    it('looks for feeds when the RSS mode is chosen after the URL was typed', async () => {
      feedsServiceMock.discoverFeeds.mockResolvedValue([POSTS, COMMENTS]);
      component.setSourceType('SCRAPE');
      type(SITE);
      await leaveField();
      expect(radios()).toEqual([]);

      component.setSourceType('RSS');
      await settle();
      expect(radios().map((r) => r.value)).toEqual([POSTS.url, COMMENTS.url]);
    });

    it('does not look for feeds outside the RSS mode or for an invalid URL', async () => {
      type('example');
      await leaveField();
      component.setSourceType('SCRAPE');
      type(SITE);
      await leaveField();
      await component.onSubmit();

      expect(feedsServiceMock.discoverFeeds).not.toHaveBeenCalled();
      expect(feedsServiceMock.subscribe).toHaveBeenCalledWith(
        expect.objectContaining({ url: SITE, type: 'SCRAPE' }),
      );
    });
  });
});
