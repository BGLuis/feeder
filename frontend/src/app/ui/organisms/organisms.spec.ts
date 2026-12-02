import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SidebarComponent } from './sidebar.component';
import { ModalComponent } from './modal.component';
import { ToastHostComponent } from './toast-host.component';
import { ToastService } from '../../core/services/toast.service';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { FeedsService } from '../../core/services/feeds.service';
import { WatchlistService } from '../../core/services/watchlist.service';
import { AlertsService } from '../../core/services/alerts.service';
import { signal } from '@angular/core';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import enJson from '../../../../public/i18n/en.json';

@Component({
  imports: [SidebarComponent, ModalComponent, ToastHostComponent],
  template: `
    <app-sidebar />
    <app-modal [open]="modalOpen" title="Edit Feed" (close)="modalOpen = false">
      <p>Modal body content</p>
    </app-modal>
    <app-toast-host />
  `,
})
class OrganismsHostComponent {
  modalOpen = true;
}

describe('organisms', () => {
  let toastService: ToastService;
  let mockStorage: Record<string, string> = {};

  beforeAll(() => {
    const fakeLocalStorage = {
      getItem: (key: string) => mockStorage[key] ?? null,
      setItem: (key: string, value: string) => {
        mockStorage[key] = value;
      },
      removeItem: (key: string) => {
        delete mockStorage[key];
      },
      clear: () => {
        mockStorage = {};
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: fakeLocalStorage,
      writable: true,
      configurable: true,
    });
  });

  beforeEach(async () => {
    mockStorage = {};
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '', component: SidebarComponent }, { path: 'reader', component: SidebarComponent }]),
        provideTranslateService({ lang: 'en' }),
        ToastService,
        {
          provide: AuthService,
          useValue: {
            currentUser: () => ({ email: 'test@example.com', name: 'Test User', role: 'admin' }),
            isAdmin: () => true,
            logout: () => {},
          },
        },
        {
          provide: ThemeService,
          useValue: {
            isDarkMode: () => false,
            toggleTheme: () => {},
          },
        },
        {
          provide: FeedsService,
          useValue: {
            stats: signal({ unreadCount: 7, savedCount: 1, sourcesCount: 2, tagsCount: 1, perTagCounts: [] }),
            customFeeds: signal([{ id: 'cf-1', name: 'AI Digest', icon: 'cpu', color: '#10B981' }]),
            unreadNotificationsCount: signal(2),
            getStats: () => Promise.resolve(null),
            getCustomFeeds: () => Promise.resolve([]),
            getNotifications: () => Promise.resolve({ data: [], unreadCount: 2, total: 2 }),
          },
        },
        {
          provide: WatchlistService,
          useValue: {
            unseenCount: signal(3),
            getMonitors: () => Promise.resolve([]),
          },
        },
        {
          provide: AlertsService,
          useValue: {
            activeRulesCount: signal(4),
            getRules: () => Promise.resolve([]),
          },
        },
      ],
    }).compileComponents();
    toastService = TestBed.inject(ToastService);
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');
  });

  it('sidebar toggles collapsed state and persists in localStorage', () => {
    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges();

    const initialExpanded = fixture.componentInstance.isExpanded;
    fixture.componentInstance.toggle();
    fixture.detectChanges();

    expect(fixture.componentInstance.isExpanded).toBe(!initialExpanded);
    expect(globalThis.localStorage.getItem('sidebarExpanded')).toBe(String(!initialExpanded));
  });

  it('sidebar renders System Admin when user is admin', () => {
    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges();

    const aside = fixture.nativeElement.querySelector('aside') as HTMLElement;
    expect(aside.textContent).toContain('System Admin');
    expect(aside.textContent).toContain('Read');
    expect(aside.textContent).toContain('System');
    expect(aside.textContent).toContain('Add source');
    expect(aside.textContent).toContain('Watchlist');
    expect(aside.textContent).toContain('Alerts');
    expect(aside.textContent).toContain('My feeds');
    expect(aside.textContent).toContain('AI Digest');
  });

  it('modal renders title and closes on button click', () => {
    const fixture = TestBed.createComponent(OrganismsHostComponent);
    fixture.detectChanges();

    const modalTitle = fixture.nativeElement.querySelector('#modal-title') as HTMLElement;
    expect(modalTitle.textContent?.trim()).toBe('Edit Feed');

    const closeBtn = fixture.nativeElement.querySelector('app-modal button') as HTMLButtonElement;
    expect(closeBtn).toBeTruthy();
    closeBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.modalOpen).toBe(false);
  });

  it('toast host renders toasts from ToastService', () => {
    const fixture = TestBed.createComponent(OrganismsHostComponent);
    fixture.detectChanges();

    toastService.success('Feed added successfully', {
      duration: 3000,
    });
    fixture.detectChanges();

    const toastItem = fixture.nativeElement.querySelector('.toast-item') as HTMLElement;
    expect(toastItem).toBeTruthy();
    expect(toastItem.textContent).toContain('Feed added successfully');
  });

  it('bottom-nav renders 4 mobile destinations with labels', () => {
    const fixture = TestBed.createComponent(OrganismsHostComponent);
    fixture.detectChanges();

    const bottomNav = fixture.nativeElement.querySelector('app-bottom-nav nav') as HTMLElement;
    expect(bottomNav).toBeTruthy();
    const links = bottomNav.querySelectorAll('a');
    expect(links.length).toBe(4);
    expect(bottomNav.textContent).toContain('Overview');
    expect(bottomNav.textContent).toContain('Timeline');
    expect(bottomNav.textContent).toContain('Add source');
    expect(bottomNav.textContent).toContain('Settings');
  });

  it('sidebar renders external emerald indicator bar on active route without border-l', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/reader');

    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const timelineLink = fixture.nativeElement.querySelector('aside a[href="/reader"]') as HTMLElement;
    expect(timelineLink).toBeTruthy();
    expect(timelineLink.classList.contains('bg-bg-selected')).toBe(true);
    expect(timelineLink.classList.contains('border-l-[3px]')).toBe(false);

    const indicator = timelineLink.querySelector('span.bg-bg-accent') as HTMLElement;
    expect(indicator).toBeTruthy();

    const customLink = fixture.nativeElement.querySelector('aside a[href="/feeds/cf-1"]') as HTMLElement;
    expect(customLink?.querySelector('app-feed-icon svg[lucideCpu]')).toBeTruthy();
  });
});
