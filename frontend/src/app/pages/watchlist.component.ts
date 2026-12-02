import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  LucideClock,
  LucideExternalLink,
  LucideEye,
  LucideFileDiff,
  LucidePlus,
  LucideRefreshCw,
  LucideTrash2,
} from '@lucide/angular';
import {
  CreatePageMonitorPayload,
  MonitorMode,
  PageDiffResponse,
  PageMonitor,
  WatchlistService,
} from '../core/services/watchlist.service';
import { ToastService } from '../core/services/toast.service';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { ChipComponent } from '../ui/atoms/chip.component';
import { IconButtonComponent } from '../ui/atoms/icon-button.component';
import { SegmentedComponent, SegmentOption } from '../ui/atoms/segmented.component';
import { SelectComponent, SelectOption } from '../ui/atoms/select.component';
import { TagComponent } from '../ui/atoms/tag.component';
import { ToggleComponent } from '../ui/atoms/toggle.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { EmptyStateComponent } from '../ui/molecules/empty-state.component';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { SettingRowComponent } from '../ui/molecules/setting-row.component';
import { SkeletonComponent } from '../ui/molecules/skeleton.component';
import { ModalComponent } from '../ui/organisms/modal.component';
import { DiffViewerModalComponent } from './diff-viewer-modal.component';

type WatchlistFilter = 'all' | 'changed' | 'unchanged';

@Component({
  selector: 'app-watchlist',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    LucideClock,
    LucideExternalLink,
    LucideEye,
    LucideFileDiff,
    LucidePlus,
    LucideRefreshCw,
    LucideTrash2,
    BadgeComponent,
    ButtonComponent,
    ChipComponent,
    IconButtonComponent,
    SegmentedComponent,
    SelectComponent,
    TagComponent,
    ToggleComponent,
    AlertComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    SettingRowComponent,
    SkeletonComponent,
    ModalComponent,
    DiffViewerModalComponent,
  ],
  template: `
    <div class="max-w-5xl mx-auto">
      <app-page-header
        title="Watchlist & Page Diff"
        subtitle="Opt-in change tracking for selected posts, docs, pricing pages, or release notes."
      >
        <div actions class="flex items-center gap-2">
          <app-button variant="primary" size="md" (click)="openAddModal()">
            <svg lucidePlus class="w-4 h-4"></svg>
            <span>Add monitor</span>
          </app-button>
        </div>
      </app-page-header>

      <!-- Filter Chips -->
      <div class="flex flex-wrap items-center gap-2 mb-6">
        <app-chip
          label="All"
          [count]="monitors().length"
          [selected]="filter() === 'all'"
          (click)="filter.set('all')"
        ></app-chip>
        <app-chip
          label="Changed"
          [count]="changedCount()"
          [selected]="filter() === 'changed'"
          (click)="filter.set('changed')"
        ></app-chip>
        <app-chip
          label="Unchanged"
          [count]="unchangedCount()"
          [selected]="filter() === 'unchanged'"
          (click)="filter.set('unchanged')"
        ></app-chip>
      </div>

      <!-- Content -->
      @if (loading() && monitors().length === 0) {
        <div class="space-y-3">
          <app-skeleton variant="row"></app-skeleton>
          <app-skeleton variant="row"></app-skeleton>
          <app-skeleton variant="row"></app-skeleton>
        </div>
      } @else if (error()) {
        <app-alert tone="danger" title="Could not load watchlist" [description]="error()!">
          <div class="mt-3">
            <app-button variant="secondary" size="sm" (click)="loadMonitors()">Retry</app-button>
          </div>
        </app-alert>
      } @else if (filteredMonitors().length === 0) {
        <app-empty-state
          [title]="monitors().length === 0 ? 'No monitored pages yet' : 'No matching monitors'"
          [description]="
            monitors().length === 0
              ? 'Add any URL with an optional CSS selector to track line-by-line page diffs.'
              : 'No monitors match the selected filter.'
          "
        >
          <div action>
            @if (monitors().length === 0) {
              <app-button variant="primary" size="md" (click)="openAddModal()">
                Add your first monitor
              </app-button>
            } @else {
              <app-button variant="secondary" size="md" (click)="filter.set('all')">
                Show all monitors
              </app-button>
            }
          </div>
        </app-empty-state>
      } @else {
        <div class="flex flex-col gap-3">
          @for (monitor of filteredMonitors(); track monitor.id) {
            <div
              class="rounded-2xl border border-border-default bg-bg-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-border-strong transition-colors shadow-elevation-1"
            >
              <div class="min-w-0 flex-1 flex flex-col gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-heading-h3 font-medium text-text-primary truncate">
                    {{ monitor.title || monitor.url }}
                  </h3>
                  <app-badge
                    [tone]="monitor.hasUnseenDiff ? 'warning' : 'neutral'"
                    [dot]="true"
                    [label]="monitor.hasUnseenDiff ? 'Changed' : 'Unchanged'"
                  ></app-badge>
                  <app-badge
                    tone="info"
                    [label]="monitor.mode === 'NUMBER' ? 'Number' : 'Text'"
                  ></app-badge>
                </div>

                <a
                  [href]="monitor.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 text-mono-sm font-mono text-text-secondary hover:text-text-accent truncate max-w-full"
                >
                  <span class="truncate">{{ monitor.url }}</span>
                  <svg lucideExternalLink class="w-3 h-3 shrink-0"></svg>
                </a>

                <div class="flex flex-wrap items-center gap-2.5 text-xs text-text-tertiary">
                  <app-tag [label]="monitor.cssSelector || 'body'" tone="neutral"></app-tag>
                  <span class="inline-flex items-center gap-1">
                    <svg lucideClock class="w-3.5 h-3.5"></svg>
                    <span>{{ formatFrequency(monitor.checkIntervalMinutes) }}</span>
                  </span>
                  @if (monitor.lastCheckedAt) {
                    <span>· Last check {{ formatRelative(monitor.lastCheckedAt) }}</span>
                  }
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 shrink-0">
                <app-button
                  variant="secondary"
                  size="sm"
                  [disabled]="checkingId() === monitor.id"
                  (click)="onCheckNow(monitor)"
                >
                  <svg
                    lucideRefreshCw
                    class="w-3.5 h-3.5"
                    [class.animate-spin-sync]="checkingId() === monitor.id"
                  ></svg>
                  <span>{{ checkingId() === monitor.id ? 'Checking...' : 'Check now' }}</span>
                </app-button>

                <app-button
                  [variant]="monitor.hasUnseenDiff ? 'primary' : 'secondary'"
                  size="sm"
                  (click)="onViewDiff(monitor)"
                >
                  <svg lucideFileDiff class="w-3.5 h-3.5"></svg>
                  <span>View diff</span>
                </app-button>

                <app-icon-button label="Delete monitor" (click)="onDelete(monitor)">
                  <svg lucideTrash2 class="w-4 h-4 text-text-danger"></svg>
                </app-icon-button>
              </div>
            </div>
          }
        </div>
      }
    </div>

    <!-- Add Monitor Modal -->
    <app-modal
      [open]="addModalOpen()"
      title="Add page monitor"
      subtitle="Track changes on a specific URL and CSS selector."
      (close)="closeAddModal()"
    >
      <form [formGroup]="form" (ngSubmit)="onCreateMonitor()" class="flex flex-col gap-5">
        <div class="flex flex-col gap-1.5">
          <label for="monitor-url" class="text-label text-text-primary">Page URL</label>
          <input
            id="monitor-url"
            type="url"
            formControlName="url"
            placeholder="https://example.com/pricing"
            class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring text-sm font-mono"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="monitor-title" class="text-label text-text-primary">
            Label <span class="text-text-tertiary font-normal text-xs">(Optional)</span>
          </label>
          <input
            id="monitor-title"
            type="text"
            formControlName="title"
            placeholder="Pricing tiers or Changelog"
            class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring text-sm"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="monitor-selector" class="text-label text-text-primary">
            CSS Selector
            <span class="text-text-tertiary font-normal text-xs">(Defaults to body)</span>
          </label>
          <input
            id="monitor-selector"
            type="text"
            formControlName="cssSelector"
            placeholder="main, .price-amount, #changelog"
            class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring text-sm font-mono"
          />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1.5">
            <span class="text-label text-text-primary">Diff mode</span>
            <app-segmented
              [options]="modeOptions"
              [value]="selectedMode()"
              (valueChange)="selectedMode.set($event)"
              ariaLabel="Diff mode"
            ></app-segmented>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-label text-text-primary">Check frequency</span>
            <app-select
              [options]="intervalOptions"
              [value]="selectedInterval()"
              (valueChange)="selectedInterval.set($event)"
            ></app-select>
          </div>
        </div>

        <app-setting-row
          title="Headless browser (Playwright)"
          description="Enable for JavaScript-rendered pages that require full DOM execution"
        >
          <app-toggle
            [checked]="form.get('useBrowser')?.value || false"
            label="Toggle headless browser"
            (checkedChange)="form.patchValue({ useBrowser: $event })"
          ></app-toggle>
        </app-setting-row>

        @if (formError()) {
          <app-alert tone="danger" [description]="formError()!"></app-alert>
        }
      </form>

      <div footer class="flex items-center gap-2">
        <app-button variant="ghost" size="md" (click)="closeAddModal()">Cancel</app-button>
        <app-button
          variant="primary"
          size="md"
          [disabled]="form.invalid || saving()"
          (click)="onCreateMonitor()"
        >
          <svg lucideEye class="w-4 h-4"></svg>
          <span>{{ saving() ? 'Creating...' : 'Start monitoring' }}</span>
        </app-button>
      </div>
    </app-modal>

    <!-- Diff Viewer Modal -->
    <app-diff-viewer-modal
      [open]="diffModalOpen()"
      [diffData]="diffData()"
      [loading]="diffLoading()"
      [marking]="markingSeen()"
      (close)="diffModalOpen.set(false)"
      (markSeen)="onMarkDiffSeen($event)"
    ></app-diff-viewer-modal>
  `,
})
export class WatchlistComponent implements OnInit {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private watchlistService = inject(WatchlistService);
  private toast = inject(ToastService);

  monitors = signal<PageMonitor[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);
  filter = signal<WatchlistFilter>('all');

  addModalOpen = signal(false);
  saving = signal(false);
  formError = signal<string | null>(null);
  checkingId = signal<string | null>(null);

  diffModalOpen = signal(false);
  diffLoading = signal(false);
  diffData = signal<PageDiffResponse | null>(null);
  markingSeen = signal(false);

  selectedMode = signal<MonitorMode>('TEXT');
  selectedInterval = signal<number>(60);
  prefillArticleId = signal<string | null>(null);

  readonly modeOptions: SegmentOption[] = [
    { label: 'Text diff', value: 'TEXT' },
    { label: 'Number', value: 'NUMBER' },
  ];

  readonly intervalOptions: SelectOption[] = [
    { label: 'Every 15 minutes', value: 15 },
    { label: 'Every 1 hour', value: 60 },
    { label: 'Every 6 hours', value: 360 },
    { label: 'Every 24 hours', value: 1440 },
  ];

  form = this.fb.group({
    url: ['', [Validators.required, Validators.pattern('https?://.+')]],
    title: [''],
    cssSelector: [''],
    useBrowser: [false],
  });

  changedCount = computed(() => this.monitors().filter((m) => m.hasUnseenDiff).length);
  unchangedCount = computed(() => this.monitors().filter((m) => !m.hasUnseenDiff).length);

  filteredMonitors = computed(() => {
    const f = this.filter();
    const list = this.monitors();
    if (f === 'changed') return list.filter((m) => m.hasUnseenDiff);
    if (f === 'unchanged') return list.filter((m) => !m.hasUnseenDiff);
    return list;
  });

  ngOnInit() {
    this.loadMonitors();

    const qp = this.route.snapshot?.queryParamMap;
    const preUrl = qp?.get('url');
    if (preUrl) {
      this.prefillArticleId.set(qp.get('articleId'));
      this.form.patchValue({
        url: preUrl,
        title: qp.get('title') || '',
      });
      this.addModalOpen.set(true);
    }
  }

  async loadMonitors() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const list = await this.watchlistService.getMonitors();
      this.monitors.set(list || []);
    } catch (err: any) {
      this.error.set(err?.error?.message || err?.message || 'Failed to load monitors');
    } finally {
      this.loading.set(false);
    }
  }

  openAddModal() {
    this.formError.set(null);
    this.prefillArticleId.set(null);
    this.form.reset({ url: '', title: '', cssSelector: '', useBrowser: false });
    this.selectedMode.set('TEXT');
    this.selectedInterval.set(60);
    this.addModalOpen.set(true);
  }

  closeAddModal() {
    this.addModalOpen.set(false);
  }

  async onCreateMonitor() {
    if (this.form.invalid) return;
    this.saving.set(true);
    this.formError.set(null);
    const v = this.form.value;

    const payload: CreatePageMonitorPayload = {
      url: v.url!.trim(),
      title: v.title?.trim() || undefined,
      cssSelector: v.cssSelector?.trim() || undefined,
      mode: this.selectedMode(),
      useBrowser: Boolean(v.useBrowser),
      checkIntervalMinutes: Number(this.selectedInterval()) || 60,
      ...(this.prefillArticleId() ? { articleId: this.prefillArticleId() } : {}),
    };

    try {
      const created = await this.watchlistService.createMonitor(payload);
      this.monitors.update((list) => [created, ...list]);
      this.toast.success('Monitor added', { description: created.title || created.url });
      this.addModalOpen.set(false);
    } catch (err: any) {
      this.formError.set(err?.error?.message || err?.message || 'Failed to create monitor');
    } finally {
      this.saving.set(false);
    }
  }

  async onCheckNow(monitor: PageMonitor) {
    this.checkingId.set(monitor.id);
    try {
      const updated = await this.watchlistService.checkNow(monitor.id);
      this.monitors.update((list) => list.map((m) => (m.id === monitor.id ? updated : m)));
      if (updated.changed || updated.hasUnseenDiff) {
        this.toast.info('Change detected', { description: updated.title || updated.url });
      } else {
        this.toast.success('Checked — no changes', { description: updated.title || updated.url });
      }
    } catch (err: any) {
      this.toast.error('Check failed', {
        description: err?.error?.message || err?.message || 'Could not check URL',
      });
    } finally {
      this.checkingId.set(null);
    }
  }

  async onViewDiff(monitor: PageMonitor) {
    this.diffModalOpen.set(true);
    this.diffLoading.set(true);
    this.diffData.set(null);
    try {
      const res = await this.watchlistService.getDiff(monitor.id);
      this.diffData.set(res);
    } catch (err: any) {
      this.toast.error('Could not load diff', {
        description: err?.error?.message || err?.message,
      });
      this.diffModalOpen.set(false);
    } finally {
      this.diffLoading.set(false);
    }
  }

  async onMarkDiffSeen(monitorId: string) {
    this.markingSeen.set(true);
    try {
      const updated = await this.watchlistService.markSeen(monitorId);
      this.monitors.update((list) => list.map((m) => (m.id === monitorId ? updated : m)));
      this.diffData.update((curr) => (curr ? { ...curr, monitor: updated } : curr));
      this.toast.success('Diff marked as seen');
    } catch (err: any) {
      this.toast.error('Could not mark diff as seen', {
        description: err?.error?.message || err?.message,
      });
    } finally {
      this.markingSeen.set(false);
    }
  }

  async onDelete(monitor: PageMonitor) {
    try {
      await this.watchlistService.deleteMonitor(monitor.id);
      this.monitors.update((list) => list.filter((m) => m.id !== monitor.id));
      this.toast.success('Monitor deleted');
    } catch (err: any) {
      this.toast.error('Could not delete monitor', {
        description: err?.error?.message || err?.message,
      });
    }
  }

  formatFrequency(minutes: number): string {
    if (!minutes || minutes < 60) return `Every ${minutes || 60}m`;
    const hours = Math.round(minutes / 60);
    return `Every ${hours}h`;
  }

  formatRelative(value: string): string {
    try {
      return new Date(value).toLocaleString();
    } catch {
      return value;
    }
  }
}
