import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import enJson from '../../../public/i18n/en.json';
import { ToastService } from '../core/services/toast.service';
import { Webhook, WebhookDelivery } from '../core/services/webhooks.service';
import { CodeEditorComponent } from '../ui/atoms/code-editor.component';
import { WebhooksConfigComponent } from './webhooks-config.component';

const WEBHOOK: Webhook = {
  id: 'wh-1',
  url: 'https://hooks.example.com/old',
  isActive: true,
  triggerType: 'TAG',
  triggerValue: 'tech',
  payloadTemplate: '{"t":"{{item.title}}"}',
};

describe('WebhooksConfigComponent', () => {
  let fixture: ComponentFixture<WebhooksConfigComponent>;
  let http: HttpTestingController;
  let page: HTMLElement;

  const settle = async () => {
    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
  };
  const click = (label: string) => {
    const button = [...page.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
    );
    if (!button) throw new Error(`No button "${label}"`);
    button.click();
    fixture.detectChanges();
  };
  const toasts = () =>
    TestBed.inject(ToastService)
      .toasts()
      .map(({ kind, title, description }) => ({ kind, title, description }));

  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({
      imports: [WebhooksConfigComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateService({ lang: 'en' }),
      ],
    }).compileComponents();
    // Monaco is fetched from a CDN, which a unit test must not reach.
    vi.spyOn(CodeEditorComponent.prototype, 'initMonaco').mockResolvedValue();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(WebhooksConfigComponent);
    page = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne('/api/webhooks').flush([WEBHOOK]);
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('saves an edited URL with PUT, keeping the other settings and the stored secret', async () => {
    click('Edit');
    const url = page.querySelector('#webhook-url') as HTMLInputElement;
    expect(url.value).toBe(WEBHOOK.url);

    url.value = 'https://hooks.example.com/new';
    url.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    click('Save Changes');

    const req = http.expectOne('/api/webhooks/wh-1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      url: 'https://hooks.example.com/new',
      triggerType: 'TAG',
      triggerValue: 'tech',
      payloadTemplate: WEBHOOK.payloadTemplate,
    });

    req.flush({});
    await settle();
    expect(page.querySelector('#webhook-url')).toBeNull();
  });

  describe('test delivery', () => {
    it('says the test is queued, not delivered, and shows the outcome once it is logged', async () => {
      click('Send test');
      const test = http.expectOne('/api/webhooks/wh-1/test');
      expect(test.request.method).toBe('POST');
      test.flush({ queued: true });
      await settle();

      expect(toasts()).toEqual([
        { kind: 'info', title: enJson.WEBHOOKS.TEST_QUEUED, description: undefined },
      ]);

      await settle();
      http.expectOne('/api/webhooks/wh-1/deliveries').flush([]);
      fixture.detectChanges();
      expect(page.textContent).toContain('No deliveries yet');

      await vi.advanceTimersByTimeAsync(3_000);
      http.expectOne('/api/webhooks/wh-1/deliveries').flush([
        {
          id: 'd1',
          statusCode: 200,
          durationMs: 42,
          error: null,
          createdAt: '2026-01-02T03:04:05Z',
        },
      ] satisfies WebhookDelivery[]);
      fixture.detectChanges();
      expect(page.querySelector('app-webhook-deliveries-modal')?.textContent).toContain('HTTP 200');
    });

    it('ignores a second press while sending and returns focus to the button afterwards', async () => {
      const button = page.querySelector('button[aria-label="Send test"]') as HTMLButtonElement;
      button.focus();
      click('Send test');

      // Browsers drop focus from a natively disabled button, and the modal would
      // then have nothing to give it back to.
      expect(button.disabled).toBe(false);
      expect(button.getAttribute('aria-disabled')).toBe('true');
      click('Send test');
      http.expectOne('/api/webhooks/wh-1/test').flush({ queued: true });
      await settle();
      await settle();
      expect(page.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true);

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await settle();
      expect(document.activeElement).toBe(button);
      expect(button.getAttribute('aria-disabled')).toBe('false');
    });

    it('shows why the server refused the test', async () => {
      click('Send test');
      http
        .expectOne('/api/webhooks/wh-1/test')
        .flush(
          { message: 'Payload template is not valid JSON' },
          { status: 400, statusText: 'Bad Request' },
        );
      await settle();

      expect(toasts()).toEqual([
        {
          kind: 'error',
          title: 'Could not send the test',
          description: 'Payload template is not valid JSON',
        },
      ]);
      expect(page.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  describe('recent deliveries', () => {
    const open = async () => {
      click('Recent deliveries');
      await settle();
      return http.expectOne('/api/webhooks/wh-1/deliveries');
    };
    const dialog = () => page.querySelector('[role="dialog"]') as HTMLElement;

    it('shows a loading state, then status, duration, error and time of each attempt', async () => {
      const req = await open();
      expect(dialog().querySelector('app-skeleton')).toBeTruthy();

      req.flush([
        {
          id: 'd2',
          statusCode: 500,
          durationMs: 87,
          error: 'Receiver responded 500',
          createdAt: '2026-01-02T03:04:10Z',
        },
        {
          id: 'd1',
          statusCode: null,
          durationMs: 10_000,
          error: 'timeout',
          createdAt: '2026-01-02T03:04:05Z',
        },
      ] satisfies WebhookDelivery[]);
      fixture.detectChanges();

      expect(dialog().querySelector('app-skeleton')).toBeNull();
      const rows = [...dialog().querySelectorAll('li')];
      expect(rows).toHaveLength(2);
      expect(rows[0].textContent).toContain('HTTP 500');
      expect(rows[0].textContent).toContain('87 ms');
      expect(rows[0].textContent).toContain('Receiver responded 500');
      expect(rows[0].querySelector('time')?.getAttribute('datetime')).toBe('2026-01-02T03:04:10Z');
      expect(rows[1].textContent).toContain('No response');
    });

    it('reports a failed load and recovers on the next poll', async () => {
      (await open()).flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();
      expect(dialog().textContent).toContain('Could not load the deliveries');

      await vi.advanceTimersByTimeAsync(3_000);
      http.expectOne('/api/webhooks/wh-1/deliveries').flush([]);
      fixture.detectChanges();
      expect(dialog().textContent).toContain('No deliveries yet');
      expect(dialog().textContent).not.toContain('Could not load the deliveries');

      await vi.advanceTimersByTimeAsync(3_000);
      http
        .expectOne('/api/webhooks/wh-1/deliveries')
        .flush(null, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();
      expect(dialog().textContent).toContain('Could not load the deliveries');
    });

    it('stops polling when closed and refreshes the row status', async () => {
      (await open()).flush([]);
      fixture.componentInstance.closeDeliveries();
      fixture.detectChanges();
      http.expectOne('/api/webhooks').flush([{ ...WEBHOOK, lastStatusCode: 200 }]);
      fixture.detectChanges();
      expect(page.textContent).toContain('HTTP 200');

      await vi.advanceTimersByTimeAsync(10_000);
      http.expectNone('/api/webhooks/wh-1/deliveries');
    });
  });
});
