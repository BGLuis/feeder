import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DashboardComponent } from './dashboard.component';
import { provideRouter } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { signal } from '@angular/core';
import { FeedsService } from '../core/services/feeds.service';
import { IntelligenceService } from '../core/services/intelligence.service';
import enJson from '../../../public/i18n/en.json';

describe('DashboardComponent', () => {
  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;
  let feedsServiceSpy: any;

  beforeEach(async () => {
    window.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
      clear: () => undefined,
    });
    feedsServiceSpy = {
      getSubscriptions: () => Promise.resolve([{ id: '1', customName: 'Angular Blog', source: { id: 's1', name: 'Angular Blog', url: 'https://blog.angular.dev' } }]),
      getStats: () => Promise.resolve({ unreadCount: 5, savedCount: 2, sourcesCount: 1, tagsCount: 1, perTagCounts: [] }),
    };

    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        provideTranslateService({ lang: 'en' }),
        { provide: AuthService, useValue: { currentUser: signal(null), isAdmin: () => false } },
        { provide: FeedsService, useValue: feedsServiceSpy },
        {
          provide: IntelligenceService,
          useValue: {
            getTrending: () => Promise.resolve([{ term: 'angular', zScore: 4.2, burstMultiplier: 2.8, sourcesCount: 3, windowHours: 24 }]),
          },
        },
      ]
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');

    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
  });

  it('should load feeds on init', async () => {
    fixture.detectChanges(); // ngOnInit is called
    await fixture.whenStable(); // wait for promises
    fixture.detectChanges(); // update view with signal changes

    expect(component.feeds().length).toBe(1);
    expect(component.loading()).toBe(false);
    
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Angular Blog');
  });

  it('should handle error when loading feeds', async () => {
    feedsServiceSpy.getSubscriptions = vi.fn().mockRejectedValue(new Error('network error'));
    
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.feeds().length).toBe(0);
    expect(component.loading()).toBe(false);
    expect(component.error()).toBe('network error');
    
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-alert')).toBeTruthy();
    expect(compiled.textContent).toContain('network error');
    expect(compiled.querySelector('app-empty-state')).toBeFalsy();
    expect(compiled.textContent).not.toContain('No feeds yet');
  });

  it('should call getSubscriptions again when clicking retry', async () => {
    feedsServiceSpy.getSubscriptions = vi
      .fn()
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce([
        { id: '1', customName: 'Angular Blog', source: { id: 's1', name: 'Angular Blog', url: 'https://blog.angular.dev' } },
      ]);

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const retryBtn = compiled.querySelector('app-alert button') as HTMLElement;
    expect(retryBtn).toBeTruthy();
    retryBtn.click();

    await fixture.whenStable();
    fixture.detectChanges();

    expect(feedsServiceSpy.getSubscriptions).toHaveBeenCalledTimes(2);
    expect(component.feeds().length).toBe(1);
    expect(component.error()).toBeNull();
  });

  it('renders 4 stat cards and trending burst strip without New custom feed button', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelectorAll('app-stat-card').length).toBe(4);
    expect(compiled.textContent).toContain('Unread Today');
    expect(compiled.textContent).toContain('Saved for Later');
    expect(compiled.textContent).toContain('Trending now');
    expect(compiled.textContent).toContain('angular');
    expect(compiled.textContent).not.toContain('New custom feed');
  });

  it('passes deliveryMode and isPaused when saving edited subscription', async () => {
    feedsServiceSpy.updateSubscription = vi.fn().mockResolvedValue({});
    fixture.detectChanges();
    await fixture.whenStable();

    const feed = component.feeds()[0];
    component.openEditModal(feed);
    component.editDeliveryMode.set('NOTICE');
    component.editIsPaused.set(true);
    component.editHideFromTimeline.set(true);

    await component.saveEdit('Updated Name', 'https://blog.angular.dev', '');

    expect(feedsServiceSpy.updateSubscription).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({
        customName: 'Updated Name',
        deliveryMode: 'NOTICE',
        isPaused: true,
        hideFromTimeline: true,
      }),
    );
  });
});
