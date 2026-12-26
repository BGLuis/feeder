import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AdminService, AdminOverview, FailingSource } from '../core/services/admin.service';
import { ToastService } from '../core/services/toast.service';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { SkeletonComponent } from '../ui/molecules/skeleton.component';
import {
  LucideDatabase,
  LucideServer,
  LucideCpu,
  LucideRefreshCw,
  LucideSparkles,
  LucideTrash2,
  LucidePlay,
} from '@lucide/angular';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [
    CommonModule,
    TranslatePipe,
    PageHeaderComponent,
    ButtonComponent,
    BadgeComponent,
    AlertComponent,
    SkeletonComponent,
    LucideDatabase,
    LucideServer,
    LucideCpu,
    LucideRefreshCw,
    LucideSparkles,
    LucideTrash2,
    LucidePlay,
  ],
  template: `
    <div class="max-w-5xl mx-auto">
      <app-page-header
        [title]="'ADMIN.TITLE' | translate"
        [subtitle]="'ADMIN.SUBTITLE' | translate"
      >
        <div actions class="flex flex-wrap items-center gap-2.5">
          <app-button
            variant="secondary"
            size="md"
            [disabled]="isRefreshing()"
            (click)="loadOverview()"
          >
            <svg lucideRefreshCw class="w-4 h-4" [class.animate-spin]="isRefreshing()"></svg>
            <span>{{ 'COMMON.REFRESH' | translate }}</span>
          </app-button>

          <app-button
            variant="primary"
            size="md"
            [disabled]="isFetchingAll()"
            (click)="fetchAllSources()"
          >
            <svg lucidePlay class="w-4 h-4"></svg>
            <span>{{ 'ADMIN.FETCH_ALL_BTN' | translate }}</span>
          </app-button>
        </div>
      </app-page-header>

      @if (error()) {
        <div class="mb-6">
          <app-alert tone="danger" [title]="'ADMIN.LOAD_ERROR' | translate" [description]="error()!">
            <div class="mt-3">
              <app-button variant="secondary" size="sm" (click)="loadOverview()">
                {{ 'COMMON.RETRY' | translate }}
              </app-button>
            </div>
          </app-alert>
        </div>
      }

      @if (loading() && !overview()) {
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-8">
          <app-skeleton variant="row"></app-skeleton>
          <app-skeleton variant="row"></app-skeleton>
          <app-skeleton variant="row"></app-skeleton>
          <app-skeleton variant="row"></app-skeleton>
        </div>
      } @else if (overview(); as data) {
        <!-- Service status & queue cards -->
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5 mb-8">
          <!-- MySQL Status -->
          <div
            class="min-w-0 bg-bg-surface rounded-2xl border border-border-default p-6 flex flex-col justify-between shadow-elevation-1"
          >
            <div>
              <div class="flex items-center justify-between gap-2 flex-wrap mb-4">
                <div
                  class="w-11 h-11 rounded-xl bg-bg-muted flex items-center justify-center text-icon-secondary shrink-0"
                >
                  <svg lucideDatabase class="w-5 h-5"></svg>
                </div>
                <app-badge
                  [label]="data.db.status"
                  [tone]="data.db.status === 'up' || data.db.status === 'ok' || data.db.status === 'connected' ? 'accent' : 'danger'"
                  [dot]="true"
                ></app-badge>
              </div>
              <h3 class="text-heading-h3 font-medium text-text-primary">{{ 'ADMIN.DATABASE' | translate }}</h3>
              <p class="text-text-secondary text-xs mt-1">
                {{ data.totalArticles }} {{ 'ADMIN.ARTICLES_COUNT' | translate }}
              </p>
            </div>
            <div class="mt-6 pt-4 border-t border-border-subtle flex items-center justify-between text-xs text-text-tertiary">
              <span>{{ 'ADMIN.LATENCY' | translate }}</span>
              <span class="font-mono text-text-primary font-medium">{{ data.db.latencyMs }}ms</span>
            </div>
          </div>

          <!-- Redis Status -->
          <div
            class="min-w-0 bg-bg-surface rounded-2xl border border-border-default p-6 flex flex-col justify-between shadow-elevation-1"
          >
            <div>
              <div class="flex items-center justify-between gap-2 flex-wrap mb-4">
                <div
                  class="w-11 h-11 rounded-xl bg-bg-muted flex items-center justify-center text-icon-secondary shrink-0"
                >
                  <svg lucideServer class="w-5 h-5"></svg>
                </div>
                <app-badge
                  [label]="data.redis.status"
                  [tone]="data.redis.status === 'up' || data.redis.status === 'ok' || data.redis.status === 'connected' || data.redis.status === 'ready' ? 'accent' : 'warning'"
                  [dot]="true"
                ></app-badge>
              </div>
              <h3 class="text-heading-h3 font-medium text-text-primary">{{ 'ADMIN.REDIS' | translate }}</h3>
              <p class="text-text-secondary text-xs mt-1">{{ 'ADMIN.WEBHOOK_QUEUE' | translate }}</p>
            </div>
            <div class="mt-6 pt-4 border-t border-border-subtle flex items-center justify-between text-xs text-text-tertiary">
              <span>{{ 'ADMIN.QUEUE_ACTIVE' | translate }}</span>
              <span class="font-mono text-text-primary font-medium">
                {{ data.queues.webhooks.active }} / {{ data.queues.webhooks.waiting }}
              </span>
            </div>
          </div>

          <!-- Scraper Worker -->
          <div
            class="min-w-0 bg-bg-surface rounded-2xl border border-border-default p-6 flex flex-col justify-between shadow-elevation-1"
          >
            <div>
              <div class="flex items-center justify-between gap-2 flex-wrap mb-4">
                <div
                  class="w-11 h-11 rounded-xl bg-bg-muted flex items-center justify-center text-icon-secondary shrink-0"
                >
                  <svg lucideCpu class="w-5 h-5"></svg>
                </div>
                <app-badge
                  [label]="data.queues.scraper.active > 0 ? ('ADMIN.WORKING' | translate) : ('ADMIN.IDLE' | translate)"
                  [tone]="data.queues.scraper.active > 0 ? 'accent' : 'info'"
                  [dot]="true"
                ></app-badge>
              </div>
              <h3 class="text-heading-h3 font-medium text-text-primary">{{ 'ADMIN.SCRAPER_WORKER' | translate }}</h3>
              <p class="text-text-secondary text-xs mt-1">
                {{ data.activeSourcesCount }} / {{ data.totalSources }} {{ 'ADMIN.ACTIVE_SOURCES' | translate }}
              </p>
            </div>
            <div class="mt-6 pt-4 border-t border-border-subtle flex items-center justify-between text-xs text-text-tertiary">
              <span>{{ 'ADMIN.WAIT_FAIL' | translate }}</span>
              <span class="font-mono text-text-primary font-medium">
                {{ data.queues.scraper.waiting }} / {{ data.queues.scraper.failed }}
              </span>
            </div>
          </div>

          <!-- ML & NLP Worker -->
          <div
            class="min-w-0 bg-bg-surface rounded-2xl border border-border-default p-6 flex flex-col justify-between shadow-elevation-1"
          >
            <div>
              <div class="flex items-center justify-between gap-2 flex-wrap mb-4">
                <div
                  class="w-11 h-11 rounded-xl bg-bg-muted flex items-center justify-center text-icon-accent shrink-0"
                >
                  <svg lucideSparkles class="w-5 h-5"></svg>
                </div>
                <app-badge
                  [label]="data.queues.intelligence.active > 0 ? ('ADMIN.WORKING' | translate) : ('ADMIN.IDLE' | translate)"
                  [tone]="data.queues.intelligence.active > 0 ? 'accent' : 'info'"
                  [dot]="true"
                ></app-badge>
              </div>
              <h3 class="text-heading-h3 font-medium text-text-primary">{{ 'ADMIN.ML_NLP_WORKER' | translate }}</h3>
              <p class="text-text-secondary text-xs mt-1">
                {{ data.queues.intelligence.completed }} {{ 'ADMIN.COMPLETED' | translate }}
              </p>
            </div>
            <div class="mt-6 pt-4 border-t border-border-subtle flex items-center justify-between text-xs text-text-tertiary">
              <span>{{ 'ADMIN.WAIT_FAIL' | translate }}</span>
              <span class="font-mono text-text-primary font-medium">
                {{ data.queues.intelligence.waiting }} / {{ data.queues.intelligence.failed }}
              </span>
            </div>
          </div>
        </div>

        <!-- Dormant Sources Banner -->
        <div
          class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-5 sm:p-6 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div>
            <div class="flex items-center gap-2.5">
              <h3 class="text-heading-h3 font-medium text-text-primary">
                {{ 'ADMIN.DORMANT_SOURCES_TITLE' | translate }}
              </h3>
              <app-badge
                [label]="String(data.dormantSourcesCount)"
                [tone]="data.dormantSourcesCount > 0 ? 'warning' : 'neutral'"
              ></app-badge>
            </div>
            <p class="text-body-sm text-text-secondary mt-1">
              {{ 'ADMIN.DORMANT_SOURCES_DESC' | translate }}
            </p>
          </div>

          <app-button
            variant="danger"
            size="md"
            [disabled]="data.dormantSourcesCount === 0 || isPruning()"
            (click)="pruneDormantSources()"
          >
            <svg lucideTrash2 class="w-4 h-4"></svg>
            <span>{{ 'ADMIN.PRUNE_DORMANT' | translate }}</span>
          </app-button>
        </div>

        <!-- Failing Sources -->
        <div class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-5 sm:p-6 mb-8">
          <h3 class="text-heading-h3 font-medium text-text-primary">
            {{ 'ADMIN.FAILING_TITLE' | translate }}
          </h3>
          <p class="text-body-sm text-text-secondary mt-1 mb-4">{{ 'ADMIN.FAILING_DESC' | translate }}</p>

          @if (failingError()) {
            <app-alert
              tone="danger"
              [title]="'ADMIN.FAILING_LOAD_ERROR' | translate"
              [description]="failingError()!"
            >
              <div class="mt-3">
                <app-button variant="secondary" size="sm" (click)="loadFailingSources()">
                  {{ 'COMMON.RETRY' | translate }}
                </app-button>
              </div>
            </app-alert>
          } @else if (failingSources(); as sources) {
            @for (source of sources; track source.id) {
              <div
                class="py-4 border-t border-border-subtle flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h4 class="font-medium text-text-primary break-words min-w-0">
                      {{ source.isPrivate ? ('ADMIN.FAILING_PRIVATE' | translate) : source.name }}
                    </h4>
                    <app-badge [label]="source.type" tone="info"></app-badge>
                  </div>
                  @if (source.isPrivate) {
                    <p class="text-xs font-mono text-text-tertiary break-all mt-1">{{ source.id }}</p>
                    <p class="text-xs text-text-secondary mt-1">{{ 'ADMIN.FAILING_PRIVATE_HINT' | translate }}</p>
                  } @else {
                    <p class="text-xs font-mono text-text-tertiary break-all mt-1">{{ source.url }}</p>
                    <p class="text-xs text-text-danger break-words mt-1">{{ source.lastError }}</p>
                  }
                </div>
                <div class="flex flex-col sm:items-end gap-1 text-xs text-text-tertiary shrink-0">
                  <span>{{ 'ADMIN.FAILING_LAST_ERROR' | translate: { time: formatDate(source.lastErrorAt) } }}</span>
                  <span>{{ 'ADMIN.FAILING_MISSES' | translate: { count: source.consecutiveMisses } }}</span>
                  <span>{{ 'FEED.NEXT_FETCH' | translate }}: {{ formatDate(source.nextFetchAt) }}</span>
                  <span>{{ 'ADMIN.FAILING_SUBSCRIBERS' | translate: { count: source.subscriberCount } }}</span>
                </div>
              </div>
            } @empty {
              <p class="text-body-sm text-text-tertiary italic">{{ 'ADMIN.FAILING_EMPTY' | translate }}</p>
            }
          } @else {
            <app-skeleton variant="row"></app-skeleton>
          }
        </div>

        <!-- Logs & Queue Section -->
        <div class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
            <div>
              <h2 class="text-heading-h2 font-medium text-text-primary">{{ 'ADMIN.LOGS_TITLE' | translate }}</h2>
              <p class="text-body-sm text-text-secondary mt-0.5">{{ 'ADMIN.LOGS_SUBTITLE' | translate }}</p>
            </div>
            <app-button (click)="loadOverview()" variant="secondary" size="md" [disabled]="isRefreshing()">
              <svg lucideRefreshCw class="w-4 h-4" [class.animate-spin]="isRefreshing()"></svg>
              <span>{{ 'ADMIN.REFRESH_LOGS' | translate }}</span>
            </app-button>
          </div>

          <div
            class="bg-bg-field rounded-xl border border-border-default p-4 font-mono text-xs text-text-secondary h-64 overflow-x-auto overflow-y-auto flex flex-col gap-1.5"
          >
            @if (data.recentLogs.length === 0) {
              <p class="text-text-tertiary italic">{{ 'ADMIN.NO_LOGS' | translate }}</p>
            } @else {
              @for (line of data.recentLogs; track $index) {
                <p class="whitespace-pre">{{ line }}</p>
              }
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class AdminComponent implements OnInit {
  readonly String = String;

  private adminService = inject(AdminService);
  private toast = inject(ToastService, { optional: true });
  private translate = inject(TranslateService);

  overview = signal<AdminOverview | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);
  failingSources = signal<FailingSource[] | null>(null);
  failingError = signal<string | null>(null);
  isRefreshing = signal(false);
  isFetchingAll = signal(false);
  isPruning = signal(false);

  ngOnInit() {
    void this.loadOverview();
  }

  async loadOverview() {
    void this.loadFailingSources();
    this.isRefreshing.set(true);
    this.error.set(null);
    try {
      const data = await this.adminService.getOverview();
      this.overview.set(data);
    } catch (err: any) {
      this.error.set(err?.error?.message || err?.message || 'Failed to load admin overview');
    } finally {
      this.loading.set(false);
      this.isRefreshing.set(false);
    }
  }

  async loadFailingSources() {
    this.failingError.set(null);
    try {
      this.failingSources.set(await this.adminService.getFailingSources());
    } catch (err: any) {
      this.failingError.set(err?.error?.message || err?.message || 'Failed to load failing sources');
    }
  }

  formatDate(value: string | null): string {
    return value ? new Date(value).toLocaleString() : '—';
  }

  async fetchAllSources() {
    this.isFetchingAll.set(true);
    try {
      const res = await this.adminService.fetchAll();
      this.toast?.success(
        this.t('ADMIN.FETCH_ALL_SUCCESS', `Queued ${res.queuedCount} active sources`, {
          count: res.queuedCount,
        }),
      );
      await this.loadOverview();
    } catch {
      this.toast?.error(this.t('ADMIN.FETCH_ALL_ERROR', 'Failed to enqueue sources'));
    } finally {
      this.isFetchingAll.set(false);
    }
  }

  async pruneDormantSources() {
    this.isPruning.set(true);
    try {
      const res = await this.adminService.pruneDormantSources();
      this.toast?.success(
        this.t('ADMIN.PRUNE_SUCCESS', `Pruned ${res.deletedCount} dormant sources`, {
          count: res.deletedCount,
        }),
      );
      await this.loadOverview();
    } catch {
      this.toast?.error(this.t('ADMIN.PRUNE_ERROR', 'Failed to prune dormant sources'));
    } finally {
      this.isPruning.set(false);
    }
  }

  private t(key: string, fallback: string, params?: Record<string, unknown>): string {
    const res = this.translate.instant(key, params);
    return !res || res === key ? fallback : res;
  }
}
