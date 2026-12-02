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
});
