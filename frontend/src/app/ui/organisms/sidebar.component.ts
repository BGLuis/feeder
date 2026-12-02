import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  LucideRss,
  LucideLayoutDashboard,
  LucideNewspaper,
  LucidePlus,
  LucideServer,
  LucideSettings,
  LucideSun,
  LucideMoon,
  LucideLogOut,
  LucideChevronLeft,
  LucideChevronRight,
  LucideEye,
  LucideBell,
  LucideZap,
  LucideLayers,
} from '@lucide/angular';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { FeedsService, AppNotification } from '../../core/services/feeds.service';
import { WatchlistService } from '../../core/services/watchlist.service';
import { AlertsService } from '../../core/services/alerts.service';
import { AvatarComponent } from '../atoms/avatar.component';
import { CounterComponent } from '../atoms/counter.component';
import { BottomNavComponent } from './bottom-nav.component';
import { NotificationDrawerComponent } from '../molecules/notification-drawer.component';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    RouterLinkActive,
    TranslatePipe,
    AvatarComponent,
    CounterComponent,
    BottomNavComponent,
    NotificationDrawerComponent,
    LucideRss,
    LucideLayoutDashboard,
    LucideNewspaper,
    LucidePlus,
    LucideServer,
    LucideSettings,
    LucideSun,
    LucideMoon,
    LucideLogOut,
    LucideChevronLeft,
    LucideChevronRight,
    LucideEye,
    LucideBell,
    LucideZap,
    LucideLayers,
  ],
  template: `
    <!-- Desktop Sidebar -->
    <aside
      class="hidden md:flex h-full bg-bg-sidebar border-r border-border-default flex-col py-6 transition-all duration-slow ease-standard relative select-none shrink-0"
      [class.w-[248px]]="isExpanded"
      [class.w-[72px]]="!isExpanded"
    >
      <!-- Collapse toggle button -->
      <button
        type="button"
        (click)="toggle()"
        class="press absolute -right-3 top-8 bg-bg-surface border border-border-default text-icon-secondary hover:text-icon-primary rounded-full p-1 z-20 shadow-elevation-1 transition-transform hover:scale-110 focus:outline-none focus:shadow-focus-ring"
        [attr.aria-label]="isExpanded ? ('NAV.COLLAPSE_SIDEBAR' | translate) : ('NAV.EXPAND_SIDEBAR' | translate)"
      >
        @if (isExpanded) {
          <svg lucideChevronLeft class="w-3.5 h-3.5"></svg>
        } @else {
          <svg lucideChevronRight class="w-3.5 h-3.5"></svg>
        }
      </button>

      <!-- Logo Feeder + Notifications Bell -->
      <div
        class="flex items-center overflow-hidden h-10 px-4"
        [class.justify-center]="!isExpanded"
        [class.justify-between]="isExpanded"
      >
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-xl bg-bg-inverse text-text-inverse flex items-center justify-center shrink-0 shadow-elevation-1">
            <svg lucideRss class="w-4 h-4"></svg>
          </div>
          @if (isExpanded) {
            <span class="text-xl font-medium text-text-primary tracking-tight truncate transition-opacity duration-fast ease-standard">Feeder</span>
          }
        </div>

        @if (isExpanded) {
          <button
            type="button"
            (click)="openNotifications()"
            class="press relative p-1.5 rounded-lg text-icon-secondary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [title]="'NOTIFICATIONS.TITLE' | translate"
            [attr.aria-label]="'NOTIFICATIONS.TITLE' | translate"
          >
            <svg lucideBell class="w-4 h-4"></svg>
            @if (unreadNotifications() > 0) {
              <span
                class="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-bg-accent"
                aria-hidden="true"
              ></span>
            }
          </button>
        }
      </div>

      <!-- Navigation groups -->
      <nav class="flex-1 mt-8 flex flex-col w-full px-3 gap-6 overflow-y-auto custom-scrollbar">
        <!-- READ Section -->
        <div>
          @if (isExpanded) {
            <span class="text-overline uppercase text-text-tertiary px-3 mb-2 block tracking-wider font-semibold">
              {{ 'NAV.SECTION_READ' | translate }}
            </span>
          }
          <div class="flex flex-col gap-1">
            <a
              routerLink="/"
              [routerLinkActiveOptions]="{ exact: true }"
              routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
              class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
              [class.justify-center]="!isExpanded"
              [class.h-10]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.py-2.5]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.DASHBOARD' | translate) : ''"
            >
              <svg lucideLayoutDashboard class="w-4 h-4 shrink-0"></svg>
              @if (isExpanded) {
                <span class="truncate">{{ 'NAV.DASHBOARD' | translate }}</span>
              }
            </a>

            <a
              routerLink="/reader"
              routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
              class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
              [class.justify-center]="!isExpanded"
              [class.h-10]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.py-2.5]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.TIMELINE' | translate) : ''"
            >
              <svg lucideNewspaper class="w-4 h-4 shrink-0"></svg>
              @if (isExpanded) {
                <span class="truncate flex-1">{{ 'NAV.TIMELINE' | translate }}</span>
                <app-counter [value]="unreadArticlesCount()"></app-counter>
              }
            </a>

            <a
              routerLink="/discover"
              routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
              class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
              [class.justify-center]="!isExpanded"
              [class.h-10]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.py-2.5]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.DISCOVER' | translate) : ''"
            >
              <svg lucidePlus class="w-4 h-4 shrink-0"></svg>
              @if (isExpanded) {
                <span class="truncate">{{ 'NAV.DISCOVER' | translate }}</span>
              }
            </a>

            <a
              routerLink="/watchlist"
              routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
              class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
              [class.justify-center]="!isExpanded"
              [class.h-10]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.py-2.5]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.WATCHLIST' | translate) : ''"
            >
              <svg lucideEye class="w-4 h-4 shrink-0"></svg>
              @if (isExpanded) {
                <span class="truncate flex-1">{{ 'NAV.WATCHLIST' | translate }}</span>
                <app-counter [value]="watchlistUnseenCount()"></app-counter>
              }
            </a>

            <a
              routerLink="/alerts"
              routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
              class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
              [class.justify-center]="!isExpanded"
              [class.h-10]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.py-2.5]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.ALERTS' | translate) : ''"
            >
              <svg lucideZap class="w-4 h-4 shrink-0"></svg>
              @if (isExpanded) {
                <span class="truncate flex-1">{{ 'NAV.ALERTS' | translate }}</span>
                <app-counter [value]="alertsActiveCount()"></app-counter>
              }
            </a>
          </div>
        </div>

        <!-- MY FEEDS Section -->
        <div>
          @if (isExpanded) {
            <div class="flex items-center justify-between px-3 mb-2">
              <span class="text-overline uppercase text-text-tertiary tracking-wider font-semibold">
                {{ 'NAV.MY_FEEDS' | translate }}
              </span>
              <a
                routerLink="/feeds/new"
                class="text-xs font-medium text-text-accent hover:underline inline-flex items-center gap-0.5"
                [title]="'NAV.NEW_FEED' | translate"
              >
                <span>+ {{ 'NAV.NEW_FEED_SHORT' | translate }}</span>
              </a>
            </div>
          }
          <div class="flex flex-col gap-1">
            @for (cf of customFeeds(); track cf.id) {
              <a
                [routerLink]="['/feeds', cf.id]"
                routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
                class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
                [class.justify-center]="!isExpanded"
                [class.h-10]="!isExpanded"
                [class.w-10]="!isExpanded"
                [class.mx-auto]="!isExpanded"
                [class.px-3]="isExpanded"
                [class.py-2]="isExpanded"
                [class.gap-3]="isExpanded"
                [title]="!isExpanded ? cf.name : ''"
              >
                <svg lucideLayers class="w-4 h-4 shrink-0"></svg>
                @if (isExpanded) {
                  <span class="truncate">{{ cf.name }}</span>
                }
              </a>
            }

            @if (!isExpanded || customFeeds().length === 0) {
              <a
                routerLink="/feeds/new"
                routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
                class="press flex items-center rounded-lg text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
                [class.justify-center]="!isExpanded"
                [class.h-10]="!isExpanded"
                [class.w-10]="!isExpanded"
                [class.mx-auto]="!isExpanded"
                [class.px-3]="isExpanded"
                [class.py-2]="isExpanded"
                [class.gap-3]="isExpanded"
                [title]="!isExpanded ? ('NAV.NEW_FEED' | translate) : ''"
              >
                <svg lucidePlus class="w-4 h-4 shrink-0"></svg>
                @if (isExpanded) {
                  <span class="truncate">{{ 'NAV.NEW_FEED' | translate }}</span>
                }
              </a>
            }
          </div>
        </div>

        <!-- SYSTEM Section -->
        <div>
          @if (isExpanded) {
            <span class="text-overline uppercase text-text-tertiary px-3 mb-2 block tracking-wider font-semibold">
              {{ 'NAV.SECTION_SYSTEM' | translate }}
            </span>
          }
          <div class="flex flex-col gap-1">
            @if (authService.isAdmin()) {
              <a
                routerLink="/admin"
                routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
                class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
                [class.justify-center]="!isExpanded"
                [class.h-10]="!isExpanded"
                [class.w-10]="!isExpanded"
                [class.mx-auto]="!isExpanded"
                [class.px-3]="isExpanded"
                [class.py-2.5]="isExpanded"
                [class.gap-3]="isExpanded"
                [title]="!isExpanded ? ('NAV.ADMIN' | translate) : ''"
              >
                <svg lucideServer class="w-4 h-4 shrink-0"></svg>
                @if (isExpanded) {
                  <span class="truncate">{{ 'NAV.ADMIN' | translate }}</span>
                }
              </a>
            }

            <a
              routerLink="/settings"
              routerLinkActive="bg-bg-selected text-text-primary border-l-[3px] border-l-border-focus font-medium"
              class="press flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm"
              [class.justify-center]="!isExpanded"
              [class.h-10]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.py-2.5]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.SETTINGS' | translate) : ''"
            >
              <svg lucideSettings class="w-4 h-4 shrink-0"></svg>
              @if (isExpanded) {
                <span class="truncate">{{ 'NAV.SETTINGS' | translate }}</span>
              }
            </a>
          </div>
        </div>
      </nav>

      <!-- Footer: User & actions -->
      <div
        class="mt-auto pt-4 border-t border-border-subtle w-full flex items-center overflow-hidden px-3"
        [class.flex-col]="!isExpanded"
        [class.gap-3]="!isExpanded"
        [class.justify-between]="isExpanded"
      >
        @if (isExpanded) {
          <a
            routerLink="/settings"
            class="flex items-center gap-2.5 cursor-pointer group/user overflow-hidden flex-1 min-w-0 mr-2 p-1 rounded-lg hover:bg-bg-hover transition-colors"
          >
            <app-avatar [name]="userName()" size="sm"></app-avatar>
            <div class="flex flex-col overflow-hidden min-w-0">
              <span class="text-xs font-medium text-text-primary truncate">{{ userName() }}</span>
              <span class="text-[11px] text-text-tertiary capitalize truncate">{{ authService.currentUser()?.role || 'Member' }}</span>
            </div>
          </a>

          <div class="flex items-center gap-1 shrink-0">
            <button
              type="button"
              (click)="themeService.toggleTheme()"
              class="press p-1.5 rounded-md text-icon-secondary hover:text-icon-primary hover:bg-bg-hover transition-colors"
              [title]="themeService.isDarkMode() ? ('SETTINGS.LIGHT' | translate) : ('SETTINGS.DARK' | translate)"
              [attr.aria-label]="themeService.isDarkMode() ? ('SETTINGS.LIGHT' | translate) : ('SETTINGS.DARK' | translate)"
            >
              @if (themeService.isDarkMode()) {
                <svg lucideSun class="w-4 h-4"></svg>
              } @else {
                <svg lucideMoon class="w-4 h-4"></svg>
              }
            </button>
            <button
              type="button"
              (click)="logout()"
              class="press p-1.5 rounded-md text-icon-secondary hover:text-icon-danger hover:bg-bg-danger-subtle transition-colors"
              [title]="'NAV.LOGOUT' | translate"
              [attr.aria-label]="'NAV.LOGOUT' | translate"
            >
              <svg lucideLogOut class="w-4 h-4"></svg>
            </button>
          </div>
        } @else {
          <button
            type="button"
            (click)="openNotifications()"
            class="press relative p-2 rounded-md text-icon-secondary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [title]="'NOTIFICATIONS.TITLE' | translate"
            [attr.aria-label]="'NOTIFICATIONS.TITLE' | translate"
          >
            <svg lucideBell class="w-4 h-4"></svg>
            @if (unreadNotifications() > 0) {
              <span class="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-bg-accent"></span>
            }
          </button>

          <a
            routerLink="/settings"
            [title]="'NAV.SETTINGS' | translate"
            class="hover:opacity-80 transition-opacity"
          >
            <app-avatar [name]="userName()" size="sm"></app-avatar>
          </a>

          <button
            type="button"
            (click)="themeService.toggleTheme()"
            class="press p-2 rounded-md text-icon-secondary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [title]="themeService.isDarkMode() ? ('SETTINGS.LIGHT' | translate) : ('SETTINGS.DARK' | translate)"
            [attr.aria-label]="themeService.isDarkMode() ? ('SETTINGS.LIGHT' | translate) : ('SETTINGS.DARK' | translate)"
          >
            @if (themeService.isDarkMode()) {
              <svg lucideSun class="w-4 h-4"></svg>
            } @else {
              <svg lucideMoon class="w-4 h-4"></svg>
            }
          </button>

          <button
            type="button"
            (click)="logout()"
            class="press p-2 rounded-md text-icon-secondary hover:text-icon-danger hover:bg-bg-danger-subtle transition-colors"
            [title]="'NAV.LOGOUT' | translate"
            [attr.aria-label]="'NAV.LOGOUT' | translate"
          >
            <svg lucideLogOut class="w-4 h-4"></svg>
          </button>
        }
      </div>
    </aside>

    <!-- Mobile floating notification bell -->
    <button
      type="button"
      (click)="openNotifications()"
      class="md:hidden fixed top-4 right-4 z-40 h-9 w-9 rounded-full bg-bg-surface border border-border-default shadow-elevation-2 flex items-center justify-center text-icon-secondary hover:text-icon-primary"
      [attr.aria-label]="'NOTIFICATIONS.TITLE' | translate"
    >
      <svg lucideBell class="w-4 h-4"></svg>
      @if (unreadNotifications() > 0) {
        <span class="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-bg-accent"></span>
      }
    </button>

    <app-notification-drawer
      [open]="drawerOpen()"
      [notifications]="notifications()"
      [unreadCount]="unreadNotifications()"
      [loading]="notificationsLoading()"
      (close)="drawerOpen.set(false)"
      (markRead)="markNotificationRead($event)"
      (markAllRead)="markAllNotificationsRead()"
    ></app-notification-drawer>

    <!-- Mobile Bottom Navigation Component -->
    <app-bottom-nav [unreadCount]="unreadArticlesCount()"></app-bottom-nav>
  `,
})
export class SidebarComponent implements OnInit {
  authService = inject(AuthService);
  translateService = inject(TranslateService);
  themeService = inject(ThemeService);
  private feedsService = inject(FeedsService, { optional: true });
  private watchlistService = inject(WatchlistService, { optional: true });
  private alertsService = inject(AlertsService, { optional: true });
  private router = inject(Router);

  drawerOpen = signal(false);
  notifications = signal<AppNotification[]>([]);
  notificationsLoading = signal(false);

  customFeeds = computed(() => this.feedsService?.customFeeds?.() ?? []);
  unreadArticlesCount = computed(() => this.feedsService?.stats?.()?.unreadCount ?? 0);
  unreadNotifications = computed(() => this.feedsService?.unreadNotificationsCount?.() ?? 0);
  watchlistUnseenCount = computed(() => this.watchlistService?.unseenCount?.() ?? 0);
  alertsActiveCount = computed(() => this.alertsService?.activeRulesCount?.() ?? 0);

  isExpanded =
    typeof localStorage !== 'undefined'
      ? localStorage.getItem('sidebarExpanded') !== 'false'
      : true;

  ngOnInit() {
    void this.loadSidebarData();
  }

  private async loadSidebarData() {
    try {
      await Promise.allSettled([
        this.feedsService?.getStats?.(),
        this.feedsService?.getCustomFeeds?.(),
        this.feedsService?.getNotifications?.({ limit: 15 }),
        this.watchlistService?.getMonitors?.(),
        this.alertsService?.getRules?.(),
      ]);
    } catch {
      /* ignore background badge hydration failures */
    }
  }

  async openNotifications() {
    this.drawerOpen.set(true);
    if (!this.feedsService?.getNotifications) return;
    this.notificationsLoading.set(true);
    try {
      const res = await this.feedsService.getNotifications({ limit: 30 });
      this.notifications.set(res?.data || []);
    } catch {
      /* ignore */
    } finally {
      this.notificationsLoading.set(false);
    }
  }

  async markNotificationRead(id: string) {
    this.notifications.update((list) =>
      list.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    try {
      await this.feedsService?.markNotificationRead?.(id);
    } catch {
      /* ignore */
    }
  }

  async markAllNotificationsRead() {
    this.notifications.update((list) => list.map((n) => ({ ...n, isRead: true })));
    try {
      await this.feedsService?.markAllNotificationsRead?.();
    } catch {
      /* ignore */
    }
  }

  toggle() {
    this.isExpanded = !this.isExpanded;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('sidebarExpanded', String(this.isExpanded));
    }
  }

  userName(): string {
    const user = this.authService.currentUser();
    return user?.name || user?.email || 'User';
  }

  logout() {
    this.authService.logout();
    this.router.navigate(['/login']);
  }
}
