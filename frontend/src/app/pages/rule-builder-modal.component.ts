import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideFlaskConical, LucidePlus, LucideTrash2, LucideWebhook } from '@lucide/angular';
import {
  AlertCondition,
  AlertMatchMode,
  AlertRule,
  AlertScopeType,
  AlertsService,
  CreateAlertRulePayload,
  TestAlertRuleResponse,
} from '../core/services/alerts.service';
import { CustomFeed, FeedsService, FeedSubscription } from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';
import { PageMonitor, WatchlistService } from '../core/services/watchlist.service';
import { WebhooksService } from '../core/services/webhooks.service';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { ChipComponent } from '../ui/atoms/chip.component';
import { IconButtonComponent } from '../ui/atoms/icon-button.component';
import { SegmentedComponent, SegmentOption } from '../ui/atoms/segmented.component';
import { SelectComponent, SelectOption } from '../ui/atoms/select.component';
import { ToggleComponent } from '../ui/atoms/toggle.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { SettingRowComponent } from '../ui/molecules/setting-row.component';
import { ModalComponent } from '../ui/organisms/modal.component';

@Component({
  selector: 'app-rule-builder-modal',
  standalone: true,
  imports: [
    FormsModule,
    LucideFlaskConical,
    LucidePlus,
    LucideTrash2,
    LucideWebhook,
    BadgeComponent,
    ButtonComponent,
    ChipComponent,
    IconButtonComponent,
    SegmentedComponent,
    SelectComponent,
    ToggleComponent,
    AlertComponent,
    SettingRowComponent,
    ModalComponent,
  ],
  template: `
    <app-modal
      [open]="open()"
      [title]="isEdit() ? 'Edit alert rule' : 'New alert rule'"
      subtitle="Combine AND/OR conditions across articles or page diffs and link notifications or webhooks."
      (close)="close.emit()"
    >
      <div class="flex flex-col gap-5">
        <!-- Rule Name -->
        <div class="flex flex-col gap-1.5">
          <label for="rule-name" class="text-label text-text-primary">Rule name</label>
          <input
            id="rule-name"
            type="text"
            [(ngModel)]="name"
            placeholder="e.g. Security CVEs or Price drop below $20"
            class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring text-sm"
          />
        </div>

        <!-- Scope Selector -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1.5">
            <span class="text-label text-text-primary">Scope</span>
            <app-select
              [options]="scopeOptions"
              [value]="scopeType()"
              (valueChange)="onScopeTypeChange($event)"
            ></app-select>
          </div>

          @if (scopeType() !== 'ALL') {
            <div class="flex flex-col gap-1.5">
              <label for="rule-scope-value" class="text-label text-text-primary">{{
                scopeValueLabel()
              }}</label>
              @if (scopeValueOptions().length > 0) {
                <app-select
                  [options]="scopeValueOptions()"
                  [value]="scopeValue()"
                  (valueChange)="scopeValue.set($event)"
                  placeholder="Select target..."
                ></app-select>
              } @else {
                <input
                  id="rule-scope-value"
                  type="text"
                  [ngModel]="scopeValue()"
                  (ngModelChange)="scopeValue.set($event)"
                  [placeholder]="scopeValuePlaceholder()"
                  class="w-full h-10 px-3 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-sm focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                />
              }
            </div>
          }
        </div>

        <!-- Match Mode (AND / OR) -->
        <div class="flex items-center justify-between gap-3">
          <span class="text-label text-text-primary">Combine conditions with</span>
          <app-segmented
            [options]="matchModeOptions"
            [value]="matchMode()"
            (valueChange)="matchMode.set($event)"
            ariaLabel="Condition match mode"
          ></app-segmented>
        </div>

        <!-- Visual AND/OR Condition Rows -->
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <span class="text-label text-text-primary">Conditions</span>
            <app-button variant="secondary" size="sm" (click)="addCondition()">
              <svg lucidePlus class="w-3.5 h-3.5"></svg>
              <span>Add condition</span>
            </app-button>
          </div>

          <div class="flex flex-col gap-2.5">
            @for (cond of conditions(); track $index; let i = $index) {
              @if (i > 0) {
                <div class="flex items-center gap-2 pl-2">
                  <span
                    class="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase bg-bg-accent-subtle text-text-accent"
                  >
                    {{ matchMode() === 'ALL' ? 'AND' : 'OR' }}
                  </span>
                  <div class="h-px flex-1 bg-border-subtle"></div>
                </div>
              }

              <div
                class="grid grid-cols-1 sm:grid-cols-[140px_140px_minmax(0,1fr)_auto] gap-2 items-center p-3 rounded-xl border border-border-default bg-bg-field"
              >
                <app-select
                  [options]="fieldOptions"
                  [value]="cond.field"
                  (valueChange)="updateCondition(i, { field: $event })"
                ></app-select>

                <app-select
                  [options]="operatorOptions"
                  [value]="cond.operator"
                  (valueChange)="updateCondition(i, { operator: $event })"
                ></app-select>

                <input
                  type="text"
                  [ngModel]="cond.value"
                  (ngModelChange)="updateCondition(i, { value: $event })"
                  placeholder="Value or regex..."
                  class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-sm font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                />

                @if (conditions().length > 1) {
                  <app-icon-button label="Remove condition" size="sm" (click)="removeCondition(i)">
                    <svg lucideTrash2 class="w-4 h-4 text-text-danger"></svg>
                  </app-icon-button>
                }
              </div>
            }
          </div>
        </div>

        <!-- Dry-Run Test against last 200 articles -->
        <div class="rounded-xl border border-border-default bg-bg-field p-4 flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="text-sm font-medium text-text-primary">Dry-run test</h4>
              <p class="text-xs text-text-secondary">
                Preview matches against your last 200 articles before saving.
              </p>
            </div>
            <app-button
              variant="secondary"
              size="sm"
              [disabled]="testing() || !hasValidConditions()"
              (click)="onTestRule()"
            >
              <svg lucideFlaskConical class="w-3.5 h-3.5"></svg>
              <span>{{ testing() ? 'Testing...' : 'Test rule' }}</span>
            </app-button>
          </div>

          @if (testResult(); as res) {
            <div class="flex flex-col gap-2 pt-2 border-t border-border-subtle">
              <div class="flex items-center gap-2">
                <app-badge
                  [tone]="res.matchCount > 0 ? 'accent' : 'neutral'"
                  [label]="res.matchCount + ' matches in last 200 articles'"
                ></app-badge>
              </div>
              @if (res.samples.length > 0) {
                <ul class="space-y-1.5 max-h-36 overflow-y-auto">
                  @for (sample of res.samples; track sample.id) {
                    <li
                      class="text-xs flex items-center justify-between gap-2 bg-bg-surface rounded-lg px-3 py-2 border border-border-subtle"
                    >
                      <a
                        [href]="sample.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-text-primary hover:text-text-accent font-medium truncate"
                      >
                        {{ sample.title }}
                      </a>
                      @if (sample.sourceName) {
                        <span class="text-text-tertiary shrink-0">{{ sample.sourceName }}</span>
                      }
                    </li>
                  }
                </ul>
              }
            </div>
          }
        </div>

        <!-- In-App Notification & Webhook Linkage -->
        <div
          class="rounded-xl border border-border-default bg-bg-field px-4 py-1 flex flex-col gap-2"
        >
          <app-setting-row
            title="In-app notification"
            description="Create a notification alert when this rule matches"
          >
            <app-toggle
              [checked]="notifyInApp()"
              label="Toggle in-app notification"
              (checkedChange)="notifyInApp.set($event)"
            ></app-toggle>
          </app-setting-row>

          <div class="pb-4 pt-1 flex flex-col gap-2">
            <span class="text-xs font-medium text-text-secondary flex items-center gap-1.5">
              <svg lucideWebhook class="w-3.5 h-3.5"></svg>
              <span>Linked webhooks</span>
            </span>
            @if (webhooksService.webhooks().length === 0) {
              <p class="text-xs text-text-tertiary">
                No webhooks configured yet. Add webhooks under Settings.
              </p>
            } @else {
              <div class="flex flex-wrap gap-2">
                @for (wh of webhooksService.webhooks(); track wh.id) {
                  <app-chip
                    [label]="wh.url"
                    [selected]="selectedWebhookIds().includes(wh.id)"
                    (selectedChange)="toggleWebhook(wh.id, $event)"
                  ></app-chip>
                }
              </div>
            }
          </div>
        </div>

        @if (error()) {
          <app-alert tone="danger" [description]="error()!"></app-alert>
        }
      </div>

      <div footer class="flex items-center gap-2">
        <app-button variant="ghost" size="md" (click)="close.emit()">Cancel</app-button>
        <app-button
          variant="primary"
          size="md"
          [disabled]="!name.trim() || !hasValidConditions() || saving()"
          (click)="onSave()"
        >
          {{ saving() ? 'Saving...' : isEdit() ? 'Save rule' : 'Create rule' }}
        </app-button>
      </div>
    </app-modal>
  `,
})
export class RuleBuilderModalComponent {
  private alertsService = inject(AlertsService);
  private feedsService = inject(FeedsService);
  private watchlistService = inject(WatchlistService);
  webhooksService = inject(WebhooksService);
  private toast = inject(ToastService);

  open = input<boolean>(false);
  rule = input<AlertRule | null>(null);

  close = output<void>();
  saved = output<AlertRule>();

  readonly scopeOptions: SelectOption[] = [
    { label: 'All sources & monitors', value: 'ALL' },
    { label: 'Custom feed', value: 'CUSTOM_FEED' },
    { label: 'Tag', value: 'TAG' },
    { label: 'Source', value: 'SOURCE' },
    { label: 'Watchlist monitor', value: 'WATCHLIST' },
  ];

  readonly matchModeOptions: SegmentOption[] = [
    { label: 'ALL (AND)', value: 'ALL' },
    { label: 'ANY (OR)', value: 'ANY' },
  ];

  readonly fieldOptions: SelectOption[] = [
    { label: 'Title', value: 'title' },
    { label: 'Content', value: 'content' },
    { label: 'URL', value: 'url' },
    { label: 'Diff text', value: 'diff_text' },
    { label: 'Diff number', value: 'diff_number' },
  ];

  readonly operatorOptions: SelectOption[] = [
    { label: 'contains', value: 'contains' },
    { label: 'not contains', value: 'not_contains' },
    { label: 'equals', value: 'equals' },
    { label: 'regex', value: 'regex' },
    { label: 'not regex', value: 'not_regex' },
    { label: '> greater than', value: 'gt' },
    { label: '< less than', value: 'lt' },
  ];

  name = '';
  scopeType = signal<AlertScopeType>('ALL');
  scopeValue = signal<string>('');
  matchMode = signal<AlertMatchMode>('ALL');
  conditions = signal<AlertCondition[]>([{ field: 'title', operator: 'contains', value: '' }]);
  notifyInApp = signal<boolean>(true);
  selectedWebhookIds = signal<string[]>([]);

  customFeeds = signal<CustomFeed[]>([]);
  subscriptions = signal<FeedSubscription[]>([]);
  monitors = signal<PageMonitor[]>([]);

  saving = signal(false);
  testing = signal(false);
  error = signal<string | null>(null);
  testResult = signal<TestAlertRuleResponse | null>(null);

  isEdit = computed(() => Boolean(this.rule()?.id));

  scopeValueLabel = computed(() => {
    switch (this.scopeType()) {
      case 'CUSTOM_FEED':
        return 'Custom feed';
      case 'SOURCE':
        return 'Source';
      case 'WATCHLIST':
        return 'Watchlist monitor';
      default:
        return 'Tag name';
    }
  });

  scopeValuePlaceholder = computed(() => {
    return this.scopeType() === 'TAG' ? 'e.g. security, ai' : 'Target ID';
  });

  scopeValueOptions = computed<SelectOption[]>(() => {
    switch (this.scopeType()) {
      case 'CUSTOM_FEED':
        return this.customFeeds().map((f) => ({ label: f.name, value: f.id }));
      case 'SOURCE':
        return this.subscriptions()
          .filter((s) => s.source?.id)
          .map((s) => ({
            label: s.customName || s.source!.name || s.source!.url,
            value: s.source!.id,
          }));
      case 'WATCHLIST':
        return this.monitors().map((m) => ({ label: m.title || m.url, value: m.id }));
      default:
        return [];
    }
  });

  hasValidConditions = computed(() =>
    this.conditions().some((c) => c.value !== undefined && String(c.value).trim().length > 0),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.error.set(null);
      this.testResult.set(null);
      this.loadContextOptions();

      const existing = this.rule();
      if (existing) {
        this.name = existing.name;
        this.scopeType.set(existing.scopeType || 'ALL');
        this.scopeValue.set(existing.scopeValue || '');
        this.matchMode.set(existing.matchMode || 'ALL');
        this.conditions.set(
          existing.conditions?.length
            ? existing.conditions.map((c) => ({ ...c }))
            : [{ field: 'title', operator: 'contains', value: '' }],
        );
        this.notifyInApp.set(existing.notifyInApp ?? true);
        this.selectedWebhookIds.set([...(existing.webhookIds || [])]);
      } else {
        this.name = '';
        this.scopeType.set('ALL');
        this.scopeValue.set('');
        this.matchMode.set('ALL');
        this.conditions.set([{ field: 'title', operator: 'contains', value: '' }]);
        this.notifyInApp.set(true);
        this.selectedWebhookIds.set([]);
      }
    });
  }

  private async loadContextOptions() {
    this.webhooksService.loadWebhooks();
    const [cfs, subs, mons] = await Promise.all([
      this.feedsService.getCustomFeeds().catch(() => [] as CustomFeed[]),
      this.feedsService.getSubscriptions().catch(() => [] as FeedSubscription[]),
      this.watchlistService.getMonitors().catch(() => [] as PageMonitor[]),
    ]);
    this.customFeeds.set(cfs || []);
    this.subscriptions.set(subs || []);
    this.monitors.set(mons || []);
  }

  onScopeTypeChange(next: AlertScopeType) {
    this.scopeType.set(next);
    this.scopeValue.set('');
  }

  addCondition() {
    this.conditions.update((curr) => [
      ...curr,
      { field: 'title', operator: 'contains', value: '' },
    ]);
  }

  removeCondition(index: number) {
    this.conditions.update((curr) => curr.filter((_, i) => i !== index));
  }

  updateCondition(index: number, patch: Partial<AlertCondition>) {
    this.conditions.update((curr) => curr.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  toggleWebhook(id: string, selected: boolean) {
    this.selectedWebhookIds.update((curr) =>
      selected ? (curr.includes(id) ? curr : [...curr, id]) : curr.filter((x) => x !== id),
    );
  }

  private cleanConditions(): AlertCondition[] {
    return this.conditions()
      .map((c) => ({ ...c, value: String(c.value ?? '').trim() }))
      .filter((c) => c.value.length > 0);
  }

  async onTestRule() {
    const cleaned = this.cleanConditions();
    if (cleaned.length === 0) return;

    this.testing.set(true);
    this.error.set(null);
    try {
      const res = await this.alertsService.testRule({
        scopeType: this.scopeType(),
        scopeValue: this.scopeType() === 'ALL' ? null : this.scopeValue().trim() || null,
        matchMode: this.matchMode(),
        conditions: cleaned,
      });
      this.testResult.set(res);
    } catch (err: any) {
      this.error.set(err?.error?.message || err?.message || 'Dry-run test failed');
    } finally {
      this.testing.set(false);
    }
  }

  async onSave() {
    const trimmedName = this.name.trim();
    const cleaned = this.cleanConditions();
    if (!trimmedName || cleaned.length === 0) return;

    this.saving.set(true);
    this.error.set(null);

    const payload: CreateAlertRulePayload = {
      name: trimmedName,
      isActive: this.rule()?.isActive ?? true,
      scopeType: this.scopeType(),
      scopeValue: this.scopeType() === 'ALL' ? null : this.scopeValue().trim() || null,
      matchMode: this.matchMode(),
      conditions: cleaned,
      notifyInApp: this.notifyInApp(),
      webhookIds: this.selectedWebhookIds(),
    };

    try {
      const existing = this.rule();
      const res = existing?.id
        ? await this.alertsService.updateRule(existing.id, payload)
        : await this.alertsService.createRule(payload);
      this.toast.success(existing?.id ? 'Alert rule updated' : 'Alert rule created', {
        description: res.name,
      });
      this.saved.emit(res);
    } catch (err: any) {
      this.error.set(err?.error?.message || err?.message || 'Could not save alert rule');
    } finally {
      this.saving.set(false);
    }
  }
}
