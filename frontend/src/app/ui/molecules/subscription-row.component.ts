import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  LucideRefreshCw,
  LucidePencil,
  LucideTrash2,
} from '@lucide/angular';
import { BadgeComponent } from '../atoms/badge.component';
import { TagComponent } from '../atoms/tag.component';
import { SourceMarkComponent } from '../atoms/source-mark.component';
import { API_BASE_URL } from '../../core/api.token';
import { buildSourceFaviconUrl } from '../../core/utils/source-favicon';

@Component({
  selector: 'app-subscription-row',
  standalone: true,
  imports: [
    CommonModule,
    TranslatePipe,
    LucideRefreshCw,
    LucidePencil,
    LucideTrash2,
    BadgeComponent,
    TagComponent,
    SourceMarkComponent,
  ],
  template: `
    <div
      class="flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-4 p-5 hover:bg-bg-hover transition-colors border-b border-border-subtle last:border-b-0 rounded-[inherit] group"
    >
      <div class="flex items-center gap-4 min-w-0 flex-1">
        <app-source-mark
          [name]="title()"
          [favicon]="faviconUrl()"
          size="lg"
        ></app-source-mark>

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2 mb-1">
            <h3 class="font-medium text-text-primary text-base truncate">
              {{ title() }}
            </h3>

            @if (feed().isPaused) {
              <app-badge [label]="'FEED.PAUSED' | translate" tone="neutral"></app-badge>
            }

            @if (feed().hideFromTimeline) {
              <app-badge [label]="'FEED.CUSTOM_FEEDS_ONLY' | translate" tone="info"></app-badge>
            }

            @if (sourceType() && sourceType() !== 'RSS') {
              <app-badge [label]="sourceType()!" tone="info"></app-badge>
            }

            @if (deliveryMode() && deliveryMode() !== 'INDIVIDUAL') {
              <app-badge [label]="deliveryMode()!" tone="warning"></app-badge>
            }

            @for (tag of feed().tags || []; track tag) {
              <app-tag [label]="tag" tone="neutral"></app-tag>
            }
          </div>

          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-text-tertiary">
            <a
              [href]="feed().source?.url"
              target="_blank"
              rel="noopener"
              class="truncate max-w-md hover:text-text-primary hover:underline transition-colors"
            >
              {{ feed().source?.url }}
            </a>
          </div>

          @if (feed().source?.lastError) {
            <div
              class="relative w-fit max-w-full mt-1"
              (mouseenter)="errorHovered.set(true)"
              (mouseleave)="errorHovered.set(false)"
              (focusin)="errorFocused.set(true)"
              (focusout)="errorFocused.set(false)"
              (document:keydown.escape)="errorHovered.set(false); errorFocused.set(false)"
            >
              <button
                type="button"
                class="block max-w-full truncate rounded-sm text-left text-xs text-text-danger focus-visible:outline-hidden focus-visible:shadow-focus-ring"
                [attr.aria-describedby]="errorTooltipId()"
              >
                {{ feed().source.lastError }}
              </button>
              <div
                role="tooltip"
                tabindex="-1"
                [id]="errorTooltipId()"
                [class.hidden]="!errorHovered() && !errorFocused()"
                class="absolute left-0 top-full z-20 w-max max-w-[min(28rem,60vw)] max-h-60 overflow-y-auto rounded-lg border border-border-default bg-bg-surface p-3 text-xs text-text-primary shadow-elevation-2"
              >
                @if (lastErrorRelative()) {
                  <p class="mb-1 text-text-tertiary">
                    {{ 'FEED.FAILED_AT' | translate: { time: lastErrorRelative() } }}
                  </p>
                }
                <p class="whitespace-pre-wrap break-words">{{ feed().source.lastError }}</p>
              </div>
            </div>
          }
        </div>
      </div>

      <div class="flex flex-wrap @2xl:flex-col items-center @2xl:items-end justify-between @2xl:justify-center gap-1 @2xl:text-right shrink-0">
        @if (health() === 'failing') {
          <app-badge
            [label]="'FEED.FETCH_FAILED' | translate"
            tone="danger"
            [dot]="true"
          ></app-badge>
        } @else if (health() === 'ok') {
          <app-badge
            [label]="'FEED.SYNCED_AGO' | translate: { time: lastFetchRelative() }"
            tone="accent"
            [dot]="true"
          ></app-badge>
        } @else {
          <app-badge
            [label]="'FEED.WAITING' | translate"
            tone="neutral"
            [dot]="true"
          ></app-badge>
        }

        @if (nextFetchTime() && !feed().isPaused) {
          <span class="text-xs text-text-tertiary whitespace-nowrap">
            {{ (health() === 'failing' ? 'FEED.NEXT_RETRY' : 'FEED.NEXT_FETCH') | translate }}:
            <span class="@2xl:block">{{ nextFetchTime() }}</span>
          </span>
        }
      </div>

      <div class="flex items-center gap-1.5 shrink-0 self-end @2xl:self-center">
        <button
          type="button"
          (click)="refresh.emit(feed())"
          class="press p-2 rounded-full text-icon-tertiary hover:text-icon-accent hover:bg-bg-muted transition-colors"
          title="Force sync"
          [attr.aria-label]="'FEED.FORCE_SYNC' | translate"
        >
          <svg lucideRefreshCw class="w-4 h-4"></svg>
        </button>
        <button
          type="button"
          (click)="edit.emit(feed())"
          class="press p-2 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-muted transition-colors"
          [title]="'FEED.EDIT_FEED' | translate"
          [attr.aria-label]="'FEED.EDIT_FEED' | translate"
        >
          <svg lucidePencil class="w-4 h-4"></svg>
        </button>
        <button
          type="button"
          (click)="delete.emit(feed())"
          class="press p-2 rounded-full text-icon-tertiary hover:text-icon-danger hover:bg-bg-danger-subtle transition-colors"
          [title]="'FEED.DELETE_SUBSCRIPTION' | translate"
          [attr.aria-label]="'FEED.DELETE_SUBSCRIPTION' | translate"
        >
          <svg lucideTrash2 class="w-4 h-4"></svg>
        </button>
      </div>
    </div>
  `,
})
export class SubscriptionRowComponent {
  private translate = inject(TranslateService, { optional: true });
  private apiBaseUrl = inject(API_BASE_URL, { optional: true }) ?? '/api';

  feed = input.required<any>();

  refresh = output<any>();
  edit = output<any>();
  delete = output<any>();

  title = computed(() => this.feed().customName || this.feed().source?.name || 'Unnamed Feed');
  faviconUrl = computed(() => buildSourceFaviconUrl(this.feed().source?.url, this.apiBaseUrl));
  sourceType = computed(() => this.feed().source?.type as string | undefined);
  deliveryMode = computed(() => this.feed().source?.deliveryMode as string | undefined);

  errorHovered = signal(false);
  errorFocused = signal(false);
  errorTooltipId = computed(() => `feed-error-${this.feed().id}`);

  // consecutiveMisses is not a failure: it also grows when a feed has no new posts.
  health = computed<'ok' | 'failing' | 'waiting'>(() => {
    const source = this.feed().source;
    if (source?.lastError) return 'failing';
    return source?.lastFetchAt ? 'ok' : 'waiting';
  });

  lastFetchRelative = computed(() => this.relativeTime(this.feed().source?.lastFetchAt));
  lastErrorRelative = computed(() => this.relativeTime(this.feed().source?.lastErrorAt));

  nextFetchTime = computed(() => {
    const next = this.feed().source?.nextFetchAt;
    if (!next) return '';
    const d = new Date(next);
    const isToday = d.toDateString() === new Date().toDateString();
    return d.toLocaleString(this.lang(), {
      ...(isToday ? {} : { month: 'short', day: 'numeric' }),
      hour: '2-digit',
      minute: '2-digit',
    });
  });

  private lang(): string {
    return this.translate?.getCurrentLang() || this.translate?.getFallbackLang() || 'en';
  }

  private relativeTime(value?: string | null): string {
    if (!value) return '';
    try {
      const d = new Date(value);
      const diffSec = Math.round((d.getTime() - Date.now()) / 1000);
      const rtf = new Intl.RelativeTimeFormat(this.lang(), { numeric: 'auto' });
      const absSec = Math.abs(diffSec);
      if (absSec < 60) return rtf.format(diffSec, 'second');
      const diffMin = Math.round(diffSec / 60);
      if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
      const diffHr = Math.round(diffMin / 60);
      if (Math.abs(diffHr) < 24) return rtf.format(diffHr, 'hour');
      return rtf.format(Math.round(diffHr / 24), 'day');
    } catch {
      return '';
    }
  }
}
