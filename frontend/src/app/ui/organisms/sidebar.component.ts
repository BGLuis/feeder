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
  LucidePanelLeft,
  LucideEye,
  LucideBell,
  LucideZap,
  LucideMenu,
  LucideX,
} from '@lucide/angular';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import { FeedsService, AppNotification } from '../../core/services/feeds.service';
import { WatchlistService } from '../../core/services/watchlist.service';
import { AlertsService } from '../../core/services/alerts.service';
import { AvatarComponent } from '../atoms/avatar.component';
import { CounterComponent } from '../atoms/counter.component';
import { FeedIconComponent } from '../atoms/feed-icon.component';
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
    FeedIconComponent,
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
    LucidePanelLeft,
    LucideEye,
    LucideBell,
    LucideZap,
    LucideMenu,
    LucideX,
  ],
  template: `
    <!-- Desktop Sidebar -->
    <aside
      class="hidden md:flex h-full bg-bg-sidebar border-r border-border-default flex-col py-5 transition-all duration-slow ease-standard relative select-none shrink-0"
      [class.w-[248px]]="isExpanded"
      [class.w-[72px]]="!isExpanded"
    >
      <!-- Header: Logo + Collapse + Notifications Bell -->
      <div
        class="flex items-center px-4 shrink-0"
        [class.flex-col]="!isExpanded"
        [class.gap-2.5]="!isExpanded"
        [class.justify-between]="isExpanded"
        [class.pl-5]="isExpanded"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-8 h-8 rounded-md bg-bg-inverse text-text-inverse flex items-center justify-center shrink-0">
            <svg lucideRss class="w-[18px] h-[18px]"></svg>
          </div>
          @if (isExpanded) {
            <span class="text-heading-h3 font-medium text-text-primary tracking-tight truncate">Feeder</span>
          }
        </div>

        <div class="flex items-center gap-1" [class.flex-col]="!isExpanded">
          @if (isExpanded) {
            <button
              type="button"
              (click)="openNotifications()"
              class="press relative w-7 h-7 rounded-full flex items-center justify-center text-icon-secondary hover:text-icon-primary hover:bg-bg-hover transition-colors"
              [title]="'NOTIFICATIONS.TITLE' | translate"
              [attr.aria-label]="'NOTIFICATIONS.TITLE' | translate"
            >
              <svg lucideBell class="w-4 h-4"></svg>
              @if (unreadNotifications() > 0) {
                <span
                  class="absolute top-1 right-1 h-2 w-2 rounded-full bg-bg-accent ring-2 ring-bg-sidebar"
                  aria-hidden="true"
                ></span>
              }
            </button>
          }

          <button
            type="button"
            (click)="toggle()"
            class="press w-7 h-7 rounded-full flex items-center justify-center text-icon-secondary hover:text-icon-primary hover:bg-bg-hover transition-colors focus:outline-hidden focus:shadow-focus-ring"
            [title]="isExpanded ? ('NAV.COLLAPSE_SIDEBAR' | translate) : ('NAV.EXPAND_SIDEBAR' | translate)"
            [attr.aria-label]="isExpanded ? ('NAV.COLLAPSE_SIDEBAR' | translate) : ('NAV.EXPAND_SIDEBAR' | translate)"
          >
            <svg lucidePanelLeft class="w-4 h-4"></svg>
          </button>
        </div>
      </div>

      <!-- Navigation groups -->
      <nav class="flex-1 mt-6 flex flex-col w-full px-4 gap-5 overflow-y-auto custom-scrollbar">
        <!-- READ Section -->
        <div>
          @if (isExpanded) {
            <span class="text-overline uppercase text-text-tertiary mb-1.5 block tracking-[0.08em] font-semibold">
              {{ 'NAV.SECTION_READ' | translate }}
            </span>
          } @else {
            <div class="w-6 h-px bg-border-default mx-auto mb-2"></div>
          }
          <div class="flex flex-col gap-0.5">
            <a
              routerLink="/"
              [routerLinkActiveOptions]="{ exact: true }"
              routerLinkActive="bg-bg-selected text-text-primary"
              #rlaOverview="routerLinkActive"
              class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
              [class.justify-center]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.DASHBOARD' | translate) : ''"
            >
              @if (rlaOverview.isActive) {
                <span
                  aria-hidden="true"
                  class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                ></span>
              }
              <svg
                lucideLayoutDashboard
                class="w-5 h-5 shrink-0 transition-colors group-hover:text-icon-primary"
                [class.text-icon-primary]="rlaOverview.isActive"
                [class.text-icon-secondary]="!rlaOverview.isActive"
              ></svg>
              @if (isExpanded) {
                <span class="truncate">{{ 'NAV.DASHBOARD' | translate }}</span>
              }
            </a>

            <a
              routerLink="/reader"
              routerLinkActive="bg-bg-selected text-text-primary"
              #rlaTimeline="routerLinkActive"
              class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
              [class.justify-center]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.TIMELINE' | translate) : ''"
            >
              @if (rlaTimeline.isActive) {
                <span
                  aria-hidden="true"
                  class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                ></span>
              }
              <span class="relative shrink-0 flex items-center justify-center">
                <svg
                  lucideNewspaper
                  class="w-5 h-5 transition-colors group-hover:text-icon-primary"
                  [class.text-icon-primary]="rlaTimeline.isActive"
                  [class.text-icon-secondary]="!rlaTimeline.isActive"
                ></svg>
                @if (!isExpanded && unreadArticlesCount() > 0) {
                  <span
                    aria-hidden="true"
                    class="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-bg-accent ring-2 ring-bg-sidebar"
                  ></span>
                }
              </span>
              @if (isExpanded) {
                <span class="truncate flex-1">{{ 'NAV.TIMELINE' | translate }}</span>
                <app-counter [value]="unreadArticlesCount()"></app-counter>
              }
            </a>

            <a
              routerLink="/discover"
              routerLinkActive="bg-bg-selected text-text-primary"
              #rlaDiscover="routerLinkActive"
              class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
              [class.justify-center]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.DISCOVER' | translate) : ''"
            >
              @if (rlaDiscover.isActive) {
                <span
                  aria-hidden="true"
                  class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                ></span>
              }
              <svg
                lucidePlus
                class="w-5 h-5 shrink-0 transition-colors group-hover:text-icon-primary"
                [class.text-icon-primary]="rlaDiscover.isActive"
                [class.text-icon-secondary]="!rlaDiscover.isActive"
              ></svg>
              @if (isExpanded) {
                <span class="truncate">{{ 'NAV.DISCOVER' | translate }}</span>
              }
            </a>

            <a
              routerLink="/watchlist"
              routerLinkActive="bg-bg-selected text-text-primary"
              #rlaWatchlist="routerLinkActive"
              class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
              [class.justify-center]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.WATCHLIST' | translate) : ''"
            >
              @if (rlaWatchlist.isActive) {
                <span
                  aria-hidden="true"
                  class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                ></span>
              }
              <span class="relative shrink-0 flex items-center justify-center">
                <svg
                  lucideEye
                  class="w-5 h-5 transition-colors group-hover:text-icon-primary"
                  [class.text-icon-primary]="rlaWatchlist.isActive"
                  [class.text-icon-secondary]="!rlaWatchlist.isActive"
                ></svg>
                @if (!isExpanded && watchlistUnseenCount() > 0) {
                  <span
                    aria-hidden="true"
                    class="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-bg-accent ring-2 ring-bg-sidebar"
                  ></span>
                }
              </span>
              @if (isExpanded) {
                <span class="truncate flex-1">{{ 'NAV.WATCHLIST' | translate }}</span>
                <app-counter [value]="watchlistUnseenCount()"></app-counter>
              }
            </a>

            <a
              routerLink="/alerts"
              routerLinkActive="bg-bg-selected text-text-primary"
              #rlaAlerts="routerLinkActive"
              class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
              [class.justify-center]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.ALERTS' | translate) : ''"
            >
              @if (rlaAlerts.isActive) {
                <span
                  aria-hidden="true"
                  class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                ></span>
              }
              <svg
                lucideZap
                class="w-5 h-5 shrink-0 transition-colors group-hover:text-icon-primary"
                [class.text-icon-primary]="rlaAlerts.isActive"
                [class.text-icon-secondary]="!rlaAlerts.isActive"
              ></svg>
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
            <div class="flex items-center justify-between mb-1.5">
              <span class="text-overline uppercase text-text-tertiary tracking-[0.08em] font-semibold">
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
          <div class="flex flex-col gap-0.5">
            @for (cf of customFeeds(); track cf.id) {
              <a
                [routerLink]="['/feeds', cf.id]"
                routerLinkActive="bg-bg-selected text-text-primary"
                #rlaCustom="routerLinkActive"
                class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
                [class.justify-center]="!isExpanded"
                [class.w-10]="!isExpanded"
                [class.mx-auto]="!isExpanded"
                [class.px-3]="isExpanded"
                [class.gap-3]="isExpanded"
                [title]="!isExpanded ? cf.name : ''"
              >
                @if (rlaCustom.isActive) {
                  <span
                    aria-hidden="true"
                    class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                  ></span>
                }
                <app-feed-icon
                  [name]="cf.icon"
                  sizeClass="w-5 h-5 shrink-0 transition-colors group-hover:text-icon-primary"
                  [class.text-icon-primary]="rlaCustom.isActive"
                  [class.text-icon-secondary]="!rlaCustom.isActive && !cf.color"
                  [style.color]="!rlaCustom.isActive && cf.color ? cf.color : null"
                ></app-feed-icon>
                @if (isExpanded) {
                  <span class="truncate">{{ cf.name }}</span>
                }
              </a>
            }

            @if (!isExpanded || customFeeds().length === 0) {
              <a
                routerLink="/feeds/new"
                routerLinkActive="bg-bg-selected text-text-primary"
                #rlaNewFeed="routerLinkActive"
                class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
                [class.justify-center]="!isExpanded"
                [class.w-10]="!isExpanded"
                [class.mx-auto]="!isExpanded"
                [class.px-3]="isExpanded"
                [class.gap-3]="isExpanded"
                [title]="!isExpanded ? ('NAV.NEW_FEED' | translate) : ''"
              >
                @if (rlaNewFeed.isActive) {
                  <span
                    aria-hidden="true"
                    class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                  ></span>
                }
                <svg
                  lucidePlus
                  class="w-5 h-5 shrink-0 transition-colors group-hover:text-icon-primary"
                  [class.text-icon-primary]="rlaNewFeed.isActive"
                  [class.text-icon-secondary]="!rlaNewFeed.isActive"
                ></svg>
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
            <span class="text-overline uppercase text-text-tertiary mb-1.5 block tracking-[0.08em] font-semibold">
              {{ 'NAV.SECTION_SYSTEM' | translate }}
            </span>
          } @else {
            <div class="w-6 h-px bg-border-default mx-auto mb-2"></div>
          }
          <div class="flex flex-col gap-0.5">
            @if (authService.isAdmin()) {
              <a
                routerLink="/admin"
                routerLinkActive="bg-bg-selected text-text-primary"
                #rlaAdmin="routerLinkActive"
                class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
                [class.justify-center]="!isExpanded"
                [class.w-10]="!isExpanded"
                [class.mx-auto]="!isExpanded"
                [class.px-3]="isExpanded"
                [class.gap-3]="isExpanded"
                [title]="!isExpanded ? ('NAV.ADMIN' | translate) : ''"
              >
                @if (rlaAdmin.isActive) {
                  <span
                    aria-hidden="true"
                    class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                  ></span>
                }
                <svg
                  lucideServer
                  class="w-5 h-5 shrink-0 transition-colors group-hover:text-icon-primary"
                  [class.text-icon-primary]="rlaAdmin.isActive"
                  [class.text-icon-secondary]="!rlaAdmin.isActive"
                ></svg>
                @if (isExpanded) {
                  <span class="truncate">{{ 'NAV.ADMIN' | translate }}</span>
                }
              </a>
            }

            <a
              routerLink="/settings"
              routerLinkActive="bg-bg-selected text-text-primary"
              #rlaSettings="routerLinkActive"
              class="press group relative flex items-center rounded-lg text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-all duration-base ease-standard text-sm font-medium h-10"
              [class.justify-center]="!isExpanded"
              [class.w-10]="!isExpanded"
              [class.mx-auto]="!isExpanded"
              [class.px-3]="isExpanded"
              [class.gap-3]="isExpanded"
              [title]="!isExpanded ? ('NAV.SETTINGS' | translate) : ''"
            >
              @if (rlaSettings.isActive) {
                <span
                  aria-hidden="true"
                  class="absolute -left-3 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-[2px] bg-bg-accent"
                ></span>
              }
              <svg
                lucideSettings
                class="w-5 h-5 shrink-0 transition-colors group-hover:text-icon-primary"
                [class.text-icon-primary]="rlaSettings.isActive"
                [class.text-icon-secondary]="!rlaSettings.isActive"
              ></svg>
              @if (isExpanded) {
                <span class="truncate">{{ 'NAV.SETTINGS' | translate }}</span>
              }
            </a>
          </div>
        </div>
      </nav>

      <!-- Footer: User & actions -->
      <div
        class="mt-auto pt-4 border-t border-border-subtle w-full flex items-center overflow-hidden px-4"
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

    <!-- Mobile Top Bar -->
    <header class="md:hidden h-14 px-4 flex items-center justify-between bg-bg-sidebar border-b border-border-default">
      <div class="flex items-center gap-2.5">
        <button
          type="button"
          (click)="mobileMenuOpen.set(true)"
          class="p-2 -ml-2 rounded-lg text-icon-secondary hover:text-icon-primary hover:bg-bg-hover transition-colors"
          [attr.aria-label]="'NAV.OPEN_MENU' | translate"
        >
          <svg lucideMenu class="w-5 h-5"></svg>
        </button>
        <a routerLink="/" class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-lg bg-bg-inverse text-text-inverse flex items-center justify-center shadow-elevation-1">
            <svg lucideRss class="w-4 h-4"></svg>
          </div>
          <span class="text-lg font-medium text-text-primary tracking-tight">Feeder</span>
        </a>
      </div>

      <div class="flex items-center gap-1.5">
        <button
          type="button"
          (click)="openNotifications()"
          class="relative h-9 w-9 rounded-full bg-bg-surface border border-border-default flex items-center justify-center text-icon-secondary hover:text-icon-primary"
          [attr.aria-label]="'NOTIFICATIONS.TITLE' | translate"
        >
          <svg lucideBell class="w-4 h-4"></svg>
          @if (unreadNotifications() > 0) {
            <span class="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-bg-accent"></span>
          }
        </button>
      </div>
    </header>

    <!-- Mobile Slide-Over Menu Drawer (Watchlist, Alerts, My Feeds, Admin, Theme, Logout) -->
    @if (mobileMenuOpen()) {
      <div class="md:hidden fixed inset-0 z-50 flex">
        <div
          class="fixed inset-0 bg-bg-overlay"
          (click)="mobileMenuOpen.set(false)"
          aria-hidden="true"
        ></div>
        <aside class="relative z-10 w-72 max-w-[85vw] h-full bg-bg-sidebar border-r border-border-default flex flex-col py-5 px-4 overflow-y-auto shadow-elevation-3">
          <div class="flex items-center justify-between mb-6">
            <div class="flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-lg bg-bg-inverse text-text-inverse flex items-center justify-center">
                <svg lucideRss class="w-4 h-4"></svg>
              </div>
              <span class="text-lg font-medium text-text-primary">Feeder</span>
            </div>
            <button
              type="button"
              (click)="mobileMenuOpen.set(false)"
              class="p-1.5 rounded-lg text-icon-secondary hover:text-icon-primary hover:bg-bg-hover"
              [attr.aria-label]="'COMMON.CLOSE' | translate"
            >
              <svg lucideX class="w-5 h-5"></svg>
            </button>
          </div>

          <div class="flex flex-col gap-6 flex-1">
            <div>
              <span class="text-overline uppercase text-text-tertiary px-2 mb-2 block font-semibold">
                {{ 'NAV.SECTION_READ' | translate }}
              </span>
              <div class="flex flex-col gap-1">
                <a
                  routerLink="/watchlist"
                  (click)="mobileMenuOpen.set(false)"
                  routerLinkActive="bg-bg-selected text-text-primary font-medium"
                  class="flex items-center justify-between px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                >
                  <span class="flex items-center gap-2.5">
                    <svg lucideEye class="w-4 h-4"></svg>
                    <span>{{ 'NAV.WATCHLIST' | translate }}</span>
                  </span>
                  @if (watchlistUnseenCount() > 0) {
                    <app-counter [value]="watchlistUnseenCount()"></app-counter>
                  }
                </a>
                <a
                  routerLink="/alerts"
                  (click)="mobileMenuOpen.set(false)"
                  routerLinkActive="bg-bg-selected text-text-primary font-medium"
                  class="flex items-center justify-between px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                >
                  <span class="flex items-center gap-2.5">
                    <svg lucideZap class="w-4 h-4"></svg>
                    <span>{{ 'NAV.ALERTS' | translate }}</span>
                  </span>
                  @if (alertsActiveCount() > 0) {
                    <app-counter [value]="alertsActiveCount()"></app-counter>
                  }
                </a>
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between px-2 mb-2">
                <span class="text-overline uppercase text-text-tertiary font-semibold">
                  {{ 'NAV.MY_FEEDS' | translate }}
                </span>
                <a
                  routerLink="/feeds/new"
                  (click)="mobileMenuOpen.set(false)"
                  class="text-xs font-medium text-text-accent hover:underline"
                >
                  + {{ 'NAV.NEW_FEED_SHORT' | translate }}
                </a>
              </div>
              <div class="flex flex-col gap-1">
                @for (cf of customFeeds(); track cf.id) {
                  <a
                    [routerLink]="['/feeds', cf.id]"
                    (click)="mobileMenuOpen.set(false)"
                    routerLinkActive="bg-bg-selected text-text-primary font-medium"
                    class="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                  >
                    <app-feed-icon
                      [name]="cf.icon"
                      sizeClass="w-4 h-4 shrink-0"
                      [style.color]="cf.color || null"
                    ></app-feed-icon>
                    <span class="truncate">{{ cf.name }}</span>
                  </a>
                }
                @if (customFeeds().length === 0) {
                  <a
                    routerLink="/feeds/new"
                    (click)="mobileMenuOpen.set(false)"
                    class="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-text-tertiary hover:bg-bg-hover hover:text-text-primary"
                  >
                    <svg lucidePlus class="w-4 h-4 shrink-0"></svg>
                    <span>{{ 'NAV.NEW_FEED' | translate }}</span>
                  </a>
                }
              </div>
            </div>

            @if (authService.isAdmin()) {
              <div>
                <span class="text-overline uppercase text-text-tertiary px-2 mb-2 block font-semibold">
                  {{ 'NAV.SECTION_SYSTEM' | translate }}
                </span>
                <a
                  routerLink="/admin"
                  (click)="mobileMenuOpen.set(false)"
                  routerLinkActive="bg-bg-selected text-text-primary font-medium"
                  class="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                >
                  <svg lucideServer class="w-4 h-4"></svg>
                  <span>{{ 'NAV.ADMIN' | translate }}</span>
                </a>
              </div>
            }
          </div>

          <div class="pt-4 mt-4 border-t border-border-subtle flex items-center justify-between">
            <a
              routerLink="/settings"
              (click)="mobileMenuOpen.set(false)"
              class="flex items-center gap-2.5 min-w-0"
            >
              <app-avatar [name]="userName()" size="sm"></app-avatar>
              <span class="text-xs font-medium text-text-primary truncate">{{ userName() }}</span>
            </a>
            <div class="flex items-center gap-1">
              <button
                type="button"
                (click)="themeService.toggleTheme()"
                class="p-2 rounded-md text-icon-secondary hover:text-icon-primary hover:bg-bg-hover"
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
                class="p-2 rounded-md text-icon-secondary hover:text-icon-danger hover:bg-bg-danger-subtle"
                [attr.aria-label]="'NAV.LOGOUT' | translate"
              >
                <svg lucideLogOut class="w-4 h-4"></svg>
              </button>
            </div>
          </div>
        </aside>
      </div>
    }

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
  mobileMenuOpen = signal(false);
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
