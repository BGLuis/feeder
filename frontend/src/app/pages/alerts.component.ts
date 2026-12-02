import { Component, computed, inject, OnInit, signal } from '@angular/core';
import {
  LucideBell,
  LucideCheck,
  LucideExternalLink,
  LucidePencil,
  LucidePlus,
  LucideTrash2,
} from '@lucide/angular';
import { AlertRule, AlertsService } from '../core/services/alerts.service';
import { FeedsService } from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { IconButtonComponent } from '../ui/atoms/icon-button.component';
import { ToggleComponent } from '../ui/atoms/toggle.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { EmptyStateComponent } from '../ui/molecules/empty-state.component';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { SkeletonComponent } from '../ui/molecules/skeleton.component';
import { RuleBuilderModalComponent } from './rule-builder-modal.component';

@Component({
  selector: 'app-alerts',
  standalone: true,
  imports: [
    LucideBell,
    LucideCheck,
    LucideExternalLink,
    LucidePencil,
    LucidePlus,
    LucideTrash2,
    BadgeComponent,
    ButtonComponent,
    IconButtonComponent,
    ToggleComponent,
    AlertComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    SkeletonComponent,
    RuleBuilderModalComponent,
  ],
  template: `
    <div class="max-w-5xl mx-auto">
      <app-page-header
        title="Alerts & Compound Rules"
        subtitle="Build AND/OR rules on article titles, content, URLs, or page diffs to trigger alerts and webhooks."
      >
        <div actions class="flex items-center gap-2">
          <app-button variant="primary" size="md" (click)="openNewRule()">
            <svg lucidePlus class="w-4 h-4"></svg>
            <span>New rule</span>
          </app-button>
        </div>
      </app-page-header>

      <!-- Compound Rules Section -->
      <section class="mb-10">
        @if (loading() && rules().length === 0) {
          <div class="space-y-3">
            <app-skeleton variant="row"></app-skeleton>
            <app-skeleton variant="row"></app-skeleton>
          </div>
        } @else if (error()) {
          <app-alert tone="danger" title="Could not load alert rules" [description]="error()!">
            <div class="mt-3">
              <app-button variant="secondary" size="sm" (click)="loadAll()">Retry</app-button>
            </div>
          </app-alert>
        } @else if (rules().length === 0) {
          <app-empty-state
            title="No alert rules yet"
            description="Create compound AND/OR rules to catch breaking topics, regex matches, or numeric threshold drops."
          >
            <div action>
              <app-button variant="primary" size="md" (click)="openNewRule()">
                Create your first rule
              </app-button>
            </div>
          </app-empty-state>
        } @else {
          <div class="flex flex-col gap-3">
            @for (rule of rules(); track rule.id) {
              <div
                class="rounded-2xl border border-border-default bg-bg-surface p-5 flex flex-col gap-4 shadow-elevation-1 hover:border-border-strong transition-colors"
              >
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div class="flex flex-wrap items-center gap-2 min-w-0">
                    <h3 class="text-heading-h3 font-medium text-text-primary truncate">
                      {{ rule.name }}
                    </h3>
                    <app-badge
                      [tone]="rule.isActive ? 'accent' : 'neutral'"
                      [dot]="rule.isActive"
                      [label]="rule.isActive ? 'Active' : 'Paused'"
                    ></app-badge>
                    <app-badge tone="info" [label]="formatScope(rule)"></app-badge>
                  </div>

                  <div class="flex items-center gap-2 shrink-0">
                    <app-toggle
                      [checked]="rule.isActive"
                      [label]="'Toggle rule ' + rule.name"
                      (checkedChange)="onToggleActive(rule, $event)"
                    ></app-toggle>
                    <app-button variant="secondary" size="sm" (click)="openEditRule(rule)">
                      <svg lucidePencil class="w-3.5 h-3.5"></svg>
                      <span>Edit</span>
                    </app-button>
                    <app-icon-button label="Delete rule" (click)="onDeleteRule(rule)">
                      <svg lucideTrash2 class="w-4 h-4 text-text-danger"></svg>
                    </app-icon-button>
                  </div>
                </div>

                <!-- Condition Pills -->
                <div class="flex flex-wrap items-center gap-2">
                  @for (cond of rule.conditions; track $index; let i = $index) {
                    @if (i > 0) {
                      <span
                        class="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-bg-muted text-text-secondary"
                      >
                        {{ rule.matchMode === 'ALL' ? 'AND' : 'OR' }}
                      </span>
                    }
                    <span
                      class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs bg-bg-field border border-border-default font-mono text-text-primary"
                    >
                      <span class="text-text-secondary">{{ cond.field }}</span>
                      <span class="text-text-accent font-semibold">{{ cond.operator }}</span>
                      <span>"{{ cond.value }}"</span>
                    </span>
                  }
                </div>

                <!-- Footer Metadata -->
                <div class="flex flex-wrap items-center gap-3 text-xs text-text-tertiary">
                  <span>{{ rule.matchCount }} matches</span>
                  @if (rule.lastMatchedAt) {
                    <span>· Last triggered {{ formatDate(rule.lastMatchedAt) }}</span>
                  }
                  @if (rule.notifyInApp) {
                    <span>· In-app alert</span>
                  }
                  @if (rule.webhookIds?.length) {
                    <span>· {{ rule.webhookIds!.length }} webhook(s)</span>
                  }
                </div>
              </div>
            }
          </div>
        }
      </section>

      <!-- Recent Alert Triggers -->
      <section class="flex flex-col gap-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-heading-h2 font-medium text-text-primary flex items-center gap-2">
            <svg lucideBell class="w-5 h-5 text-icon-secondary"></svg>
            <span>Recent alert triggers</span>
          </h2>
          @if (recentTriggers().length > 0) {
            <span class="text-xs text-text-secondary">
              {{ recentTriggers().length }} recent events
            </span>
          }
        </div>

        @if (recentTriggers().length === 0) {
          <div
            class="rounded-2xl border border-dashed border-border-default bg-bg-surface p-8 text-center text-sm text-text-secondary"
          >
            No alert triggers recorded yet. Matching articles and page diffs will appear here.
          </div>
        } @else {
          <div
            class="rounded-2xl border border-border-default bg-bg-surface divide-y divide-border-subtle shadow-elevation-1"
          >
            @for (item of recentTriggers(); track item.id) {
              <div
                class="p-4 flex items-start justify-between gap-4"
                [class.opacity-60]="item.isRead"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2 mb-1">
                    <app-badge
                      [tone]="item.kind === 'PAGE_DIFF' ? 'warning' : 'accent'"
                      [label]="item.kind === 'PAGE_DIFF' ? 'Page Diff' : 'Rule Match'"
                    ></app-badge>
                    @if (item.sourceName) {
                      <span class="text-xs text-text-secondary truncate">{{
                        item.sourceName
                      }}</span>
                    }
                    <span class="text-xs text-text-tertiary">{{ formatDate(item.createdAt) }}</span>
                  </div>
                  <p class="text-sm font-medium text-text-primary">{{ item.title }}</p>
                  @if (item.body) {
                    <p class="text-xs text-text-secondary mt-0.5 line-clamp-2">{{ item.body }}</p>
                  }
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  @if (item.url) {
                    <a
                      [href]="item.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="press p-2 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover"
                      aria-label="Open matched target"
                    >
                      <svg lucideExternalLink class="w-4 h-4"></svg>
                    </a>
                  }
                  @if (!item.isRead) {
                    <app-icon-button
                      label="Mark trigger as read"
                      size="sm"
                      (click)="markTriggerRead(item.id)"
                    >
                      <svg lucideCheck class="w-4 h-4"></svg>
                    </app-icon-button>
                  }
                </div>
              </div>
            }
          </div>
        }
      </section>
    </div>

    <!-- Rule Builder Modal -->
    <app-rule-builder-modal
      [open]="modalOpen()"
      [rule]="editingRule()"
      (close)="modalOpen.set(false)"
      (saved)="onRuleSaved($event)"
    ></app-rule-builder-modal>
  `,
})
export class AlertsComponent implements OnInit {
  private alertsService = inject(AlertsService);
  private feedsService = inject(FeedsService);
  private toast = inject(ToastService);

  rules = signal<AlertRule[]>([]);
  notifications = signal<any[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);

  modalOpen = signal(false);
  editingRule = signal<AlertRule | null>(null);

  recentTriggers = computed(() =>
    this.notifications().filter((n) => n.kind === 'RULE' || n.kind === 'PAGE_DIFF'),
  );

  ngOnInit() {
    this.loadAll();
  }

  async loadAll() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [rulesList, notifRes] = await Promise.all([
        this.alertsService.getRules(),
        this.feedsService.getNotifications({ limit: 20 }).catch(() => ({ data: [] })),
      ]);
      this.rules.set(rulesList || []);
      this.notifications.set(notifRes?.data || []);
    } catch (err: any) {
      this.error.set(err?.error?.message || err?.message || 'Failed to load alert rules');
    } finally {
      this.loading.set(false);
    }
  }

  openNewRule() {
    this.editingRule.set(null);
    this.modalOpen.set(true);
  }

  openEditRule(rule: AlertRule) {
    this.editingRule.set(rule);
    this.modalOpen.set(true);
  }

  onRuleSaved(saved: AlertRule) {
    this.modalOpen.set(false);
    this.rules.update((curr) => {
      const exists = curr.some((r) => r.id === saved.id);
      return exists ? curr.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...curr];
    });
  }

  async onToggleActive(rule: AlertRule, isActive: boolean) {
    const prev = rule.isActive;
    this.rules.update((curr) => curr.map((r) => (r.id === rule.id ? { ...r, isActive } : r)));
    try {
      const updated = await this.alertsService.updateRule(rule.id, { isActive });
      this.rules.update((curr) => curr.map((r) => (r.id === rule.id ? updated : r)));
    } catch (err: any) {
      this.rules.update((curr) =>
        curr.map((r) => (r.id === rule.id ? { ...r, isActive: prev } : r)),
      );
      this.toast.error('Could not update rule status', {
        description: err?.error?.message || err?.message,
      });
    }
  }

  async onDeleteRule(rule: AlertRule) {
    try {
      await this.alertsService.deleteRule(rule.id);
      this.rules.update((curr) => curr.filter((r) => r.id !== rule.id));
      this.toast.success('Rule deleted', { description: rule.name });
    } catch (err: any) {
      this.toast.error('Could not delete rule', {
        description: err?.error?.message || err?.message,
      });
    }
  }

  async markTriggerRead(id: string) {
    this.notifications.update((curr) =>
      curr.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    try {
      await this.feedsService.markNotificationRead(id);
    } catch {
      /* ignore optimistic fallback */
    }
  }

  formatScope(rule: AlertRule): string {
    switch (rule.scopeType) {
      case 'CUSTOM_FEED':
        return 'Custom feed';
      case 'TAG':
        return rule.scopeValue ? `Tag: ${rule.scopeValue}` : 'Tag';
      case 'SOURCE':
        return 'Source';
      case 'WATCHLIST':
        return 'Watchlist';
      default:
        return 'All sources';
    }
  }

  formatDate(value: string): string {
    try {
      return new Date(value).toLocaleString();
    } catch {
      return value;
    }
  }
}
