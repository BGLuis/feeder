import { Component, HostListener, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { LucideBell, LucideCheckCheck, LucideExternalLink, LucideX } from '@lucide/angular';
import { AppNotification } from '../../core/services/feeds.service';
import { BadgeComponent, BadgeTone } from '../atoms/badge.component';
import { ButtonComponent } from '../atoms/button.component';
import { IconButtonComponent } from '../atoms/icon-button.component';
import { EmptyStateComponent } from './empty-state.component';

@Component({
  selector: 'app-notification-drawer',
  standalone: true,
  imports: [
    CommonModule,
    TranslatePipe,
    LucideBell,
    LucideCheckCheck,
    LucideExternalLink,
    LucideX,
    BadgeComponent,
    ButtonComponent,
    IconButtonComponent,
    EmptyStateComponent,
  ],
  template: `
    @if (open()) {
      <div
        class="fixed inset-0 z-50 flex justify-end bg-bg-overlay backdrop-blur-[2px] modal-scrim-enter"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="'NOTIFICATIONS.TITLE' | translate"
        (click)="onBackdropClick($event)"
      >
        <aside
          class="w-full max-w-md h-full bg-bg-surface border-l border-border-default shadow-elevation-4 flex flex-col"
          (click)="$event.stopPropagation()"
        >
          <header class="px-6 py-5 border-b border-border-subtle flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0">
              <svg lucideBell class="w-5 h-5 text-icon-accent shrink-0" aria-hidden="true"></svg>
              <h2 class="text-heading-h3 font-medium text-text-primary truncate">
                {{ 'NOTIFICATIONS.TITLE' | translate }}
              </h2>
              @if (unreadCount() > 0) {
                <app-badge [label]="String(unreadCount())" tone="accent"></app-badge>
              }
            </div>

            <div class="flex items-center gap-2 shrink-0">
              @if (unreadCount() > 0) {
                <app-button variant="ghost" size="sm" (click)="markAllRead.emit()">
                  <svg lucideCheckCheck class="w-3.5 h-3.5"></svg>
                  <span>{{ 'NOTIFICATIONS.MARK_ALL_READ' | translate }}</span>
                </app-button>
              }
              <app-icon-button [label]="'COMMON.CLOSE' | translate" (click)="close.emit()">
                <svg lucideX class="w-4 h-4"></svg>
              </app-icon-button>
            </div>
          </header>

          <div class="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5">
            @if (loading()) {
              <div class="space-y-3 p-2">
                <div class="h-16 rounded-xl skeleton"></div>
                <div class="h-16 rounded-xl skeleton"></div>
                <div class="h-16 rounded-xl skeleton"></div>
              </div>
            } @else if (notifications().length === 0) {
              <div class="py-12">
                <app-empty-state
                  [title]="'NOTIFICATIONS.EMPTY_TITLE' | translate"
                  [description]="'NOTIFICATIONS.EMPTY_DESC' | translate"
                ></app-empty-state>
              </div>
            } @else {
              @for (item of notifications(); track item.id) {
                <div
                  class="relative rounded-xl border p-4 transition-colors cursor-pointer"
                  [class]="
                    item.isRead
                      ? 'border-border-subtle bg-bg-surface opacity-70 hover:bg-bg-hover'
                      : 'border-border-default bg-bg-surface-raised hover:border-border-strong'
                  "
                  (click)="onItemClick(item)"
                >
                  @if (!item.isRead) {
                    <span class="absolute left-0 top-3 bottom-3 w-[3px] rounded-r bg-emerald-500"></span>
                  }
                  <div class="flex items-center justify-between gap-2 mb-1.5">
                    <app-badge [label]="item.kind" [tone]="toneFor(item.kind)"></app-badge>
                    <span class="text-xs text-text-tertiary">{{ formatTime(item.createdAt) }}</span>
                  </div>
                  <p class="text-sm font-medium text-text-primary leading-snug">
                    {{ item.title }}
                  </p>
                  @if (item.body) {
                    <p class="text-xs text-text-secondary mt-1 line-clamp-2">{{ item.body }}</p>
                  }
                  <div class="mt-2 flex items-center justify-between gap-2 text-xs text-text-tertiary">
                    <span class="truncate">{{ item.sourceName || '' }}</span>
                    @if (item.url) {
                      <a
                        [href]="item.url"
                        target="_blank"
                        rel="noopener"
                        (click)="$event.stopPropagation(); markRead.emit(item.id)"
                        class="inline-flex items-center gap-1 text-text-accent hover:underline shrink-0"
                      >
                        <span>{{ 'COMMON.OPEN' | translate }}</span>
                        <svg lucideExternalLink class="w-3 h-3"></svg>
                      </a>
                    }
                  </div>
                </div>
              }
            }
          </div>
        </aside>
      </div>
    }
  `,
})
export class NotificationDrawerComponent {
  readonly String = String;

  open = input<boolean>(false);
  notifications = input<AppNotification[]>([]);
  unreadCount = input<number>(0);
  loading = input<boolean>(false);

  close = output<void>();
  markRead = output<string>();
  markAllRead = output<void>();
  openNotification = output<AppNotification>();

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.open()) {
      this.close.emit();
    }
  }

  onBackdropClick(event: MouseEvent) {
    if (event.target === event.currentTarget) {
      this.close.emit();
    }
  }

  onItemClick(item: AppNotification) {
    if (!item.isRead) {
      this.markRead.emit(item.id);
    }
    this.openNotification.emit(item);
  }

  toneFor(kind: string): BadgeTone {
    switch (kind) {
      case 'RULE':
      case 'TRENDING':
        return 'accent';
      case 'PAGE_DIFF':
      case 'NOTICE':
        return 'warning';
      case 'DIGEST':
        return 'info';
      default:
        return 'neutral';
    }
  }

  formatTime(value: string): string {
    try {
      return new Date(value).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }
}
