import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { SubscriptionRowComponent } from './subscription-row.component';
import enJson from '../../../../public/i18n/en.json';

describe('SubscriptionRowComponent source health', () => {
  let fixture: ComponentFixture<SubscriptionRowComponent>;
  const DAY_MS = 24 * 60 * 60 * 1000;

  function render(source: Record<string, unknown>, feed: Record<string, unknown> = {}) {
    fixture.componentRef.setInput('feed', {
      id: 'sub-1',
      customName: 'My feed',
      ...feed,
      source: { id: 's1', url: 'https://example.com/rss', consecutiveMisses: 0, ...source },
    });
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function tooltip() {
    return fixture.nativeElement.querySelector('[role="tooltip"]') as HTMLElement;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideTranslateService({ lang: 'en' })] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');
    fixture = TestBed.createComponent(SubscriptionRowComponent);
  });

  it('shows the failing badge and the error, then goes back to ok when a fetch clears the error', () => {
    const lastFetchAt = new Date(Date.now() - DAY_MS).toISOString();
    let row = render({ lastFetchAt, lastError: 'HTTP 503 from origin', consecutiveMisses: 1 });
    expect(row.textContent).toContain('Fetch failed');
    expect(row.textContent).toContain('HTTP 503 from origin');

    row = render({ lastFetchAt: new Date().toISOString(), lastError: null });
    expect(row.textContent).not.toContain('Fetch failed');
    expect(row.textContent).not.toContain('HTTP 503');
    expect(row.textContent).toContain('Synced');
  });

  it('treats a source with misses but no error as ok: it just published nothing new', () => {
    const row = render({ lastFetchAt: new Date().toISOString(), consecutiveMisses: 4 });
    expect(row.textContent).toContain('Synced');
    expect(row.textContent).not.toContain('Fetch failed');
    expect(row.textContent).not.toContain('misses');
  });

  it('shows waiting until the first fetch, and failing when that first fetch fails', () => {
    expect(render({ lastFetchAt: null }).textContent).toContain('Waiting');

    const row = render({ lastFetchAt: null, lastError: 'timeout' });
    expect(row.textContent).toContain('Fetch failed');
    expect(row.textContent).not.toContain('Waiting');
  });

  it('opens the full error and its time on keyboard focus and closes it with Escape', () => {
    const row = render({
      lastError: 'getaddrinfo ENOTFOUND example.com',
      lastErrorAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    });
    const trigger = row.querySelector('button[aria-describedby]') as HTMLButtonElement;
    expect(tooltip().classList).toContain('hidden');

    trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    fixture.detectChanges();
    expect(tooltip().classList).not.toContain('hidden');
    expect(tooltip().textContent).toContain('getaddrinfo ENOTFOUND example.com');
    expect(tooltip().textContent).toContain('2 hours ago');
    expect(trigger.getAttribute('aria-describedby')).toBe(tooltip().id);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(tooltip().classList).toContain('hidden');
  });

  it('stays open when the user presses inside it, so the error can be selected and copied', () => {
    const row = render({ lastError: 'getaddrinfo ENOTFOUND example.com' });
    document.body.append(row);
    const trigger = row.querySelector('button[aria-describedby]') as HTMLButtonElement;

    trigger.focus();
    tooltip().focus();
    fixture.detectChanges();
    expect(document.activeElement).toBe(tooltip());
    expect(tooltip().classList).not.toContain('hidden');

    tooltip().parentElement!.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(tooltip().classList).not.toContain('hidden');

    tooltip().blur();
    fixture.detectChanges();
    expect(tooltip().classList).toContain('hidden');
  });

  it('gives the retry a date only when it is not today', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 10, 9, 0) });
    try {
      const at = (day: number) => new Date(2026, 0, day, 15, 30).toISOString();

      let row = render({ lastError: 'x', nextFetchAt: at(10) });
      expect(row.textContent).toContain('Next retry: 03:30 PM');

      row = render({ lastError: 'x', nextFetchAt: at(13) });
      expect(row.textContent).toMatch(/Next retry: Jan 13, 03:30 PM/);

      row = render({ lastFetchAt: at(9), nextFetchAt: at(13) });
      expect(row.textContent).toMatch(/Next fetch: Jan 13, 03:30 PM/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('promises no next fetch while the subscription is paused', () => {
    const nextFetchAt = new Date(Date.now() + DAY_MS).toISOString();
    const row = render({ lastFetchAt: new Date().toISOString(), nextFetchAt }, { isPaused: true });
    expect(row.textContent).not.toContain('Next fetch');
  });
});
