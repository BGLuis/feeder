import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CreateCustomFeedPayload,
  CustomFeed,
  DeliveryMode,
  FeedsService,
  FeedSubscription,
} from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';
import { ButtonComponent } from '../ui/atoms/button.component';
import { ChipComponent } from '../ui/atoms/chip.component';
import { FEED_ICON_CATALOG, FeedIconComponent } from '../ui/atoms/feed-icon.component';
import { InputComponent } from '../ui/atoms/input.component';
import { SearchFieldComponent } from '../ui/atoms/search-field.component';
import { SegmentedComponent, SegmentOption } from '../ui/atoms/segmented.component';
import { SelectComponent, SelectOption } from '../ui/atoms/select.component';
import { TagComponent } from '../ui/atoms/tag.component';
import { ToggleComponent } from '../ui/atoms/toggle.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { SettingRowComponent } from '../ui/molecules/setting-row.component';
import { ModalComponent } from '../ui/organisms/modal.component';

const COLOR_PRESETS = ['#10B981', '#0EA5E9', '#F59E0B', '#EF4444', '#8B5CF6', '#71717A'];

@Component({
  selector: 'app-feed-builder-modal',
  standalone: true,
  imports: [
    FormsModule,
    ModalComponent,
    ButtonComponent,
    ChipComponent,
    FeedIconComponent,
    InputComponent,
    SearchFieldComponent,
    SegmentedComponent,
    SelectComponent,
    TagComponent,
    ToggleComponent,
    AlertComponent,
    SettingRowComponent,
  ],
  template: `
    <app-modal
      [open]="open()"
      [title]="isEdit() ? 'Edit custom feed' : 'New custom feed'"
      subtitle="Group sources and tags into a dedicated feed with its own delivery and notification schedule."
      (close)="onClose()"
    >
      <div class="flex flex-col gap-5">
        <!-- Feed Name + Color -->
        <app-input
          inputId="custom-feed-name"
          type="text"
          label="Feed name"
          size="md"
          [(ngModel)]="name"
          placeholder="e.g. AI Engineering, Release Trackers..."
        ></app-input>

        <div class="flex flex-col gap-2">
          <span class="text-label text-text-primary">Accent color</span>
          <div class="flex items-center gap-2">
            @for (preset of colorPresets; track preset) {
              <button
                type="button"
                (click)="color.set(preset)"
                [attr.aria-label]="'Select color ' + preset"
                [attr.aria-pressed]="color() === preset"
                class="w-7 h-7 rounded-full border-2 transition-transform focus-visible:outline-hidden focus-visible:shadow-focus-ring"
                [style.backgroundColor]="preset"
                [class]="
                  color() === preset ? 'border-text-primary scale-110' : 'border-transparent'
                "
              ></button>
            }
            @if (color()) {
              <button
                type="button"
                (click)="color.set(null)"
                class="text-xs text-text-secondary hover:text-text-primary ml-1"
              >
                Reset
              </button>
            }
          </div>
        </div>

        <!-- Feed Icon (Lucide) -->
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-label text-text-primary">Feed icon (Lucide)</span>
            <span class="inline-flex items-center gap-1.5 text-xs text-text-secondary font-mono">
              <app-feed-icon
                [name]="icon()"
                sizeClass="w-4 h-4"
                [style.color]="color() || null"
              ></app-feed-icon>
              <span>{{ icon() }}</span>
            </span>
          </div>
          <app-search-field
            [(value)]="iconSearch"
            placeholder="Search icons (e.g. film, code, news, music)..."
          ></app-search-field>
          <div
            role="radiogroup"
            aria-label="Feed icon"
            class="grid grid-cols-6 sm:grid-cols-9 gap-1.5 max-h-36 overflow-y-auto p-2 rounded-xl bg-bg-field border border-border-default"
          >
            @for (opt of filteredIcons(); track opt.name) {
              <button
                type="button"
                role="radio"
                [attr.aria-checked]="icon() === opt.name"
                [attr.aria-label]="opt.label"
                [title]="opt.label + ' (' + opt.name + ')'"
                (click)="icon.set(opt.name)"
                class="h-9 rounded-lg flex items-center justify-center border transition-all focus-visible:outline-hidden focus-visible:shadow-focus-ring"
                [class]="
                  icon() === opt.name
                    ? 'bg-bg-selected border-border-focus text-text-primary shadow-elevation-1'
                    : 'bg-bg-surface border-transparent text-icon-secondary hover:bg-bg-hover hover:text-icon-primary'
                "
                [style.color]="icon() === opt.name && color() ? color() : null"
              >
                <app-feed-icon [name]="opt.name" sizeClass="w-4 h-4"></app-feed-icon>
              </button>
            }
            @if (filteredIcons().length === 0) {
              <p class="col-span-full text-xs text-text-tertiary py-2 text-center">
                No matching icons.
              </p>
            }
          </div>
        </div>

        <!-- Sources Selection -->
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-label text-text-primary">Include sources</span>
            <span class="text-xs text-text-tertiary">
              {{ selectedSubscriptionIds().length }} / {{ subscriptions().length }} selected
            </span>
          </div>
          @if (subscriptions().length === 0) {
            <p class="text-xs text-text-tertiary">No subscribed sources available yet.</p>
          } @else {
            <app-search-field
              [(value)]="sourceSearch"
              placeholder="Search sources by name or URL..."
            ></app-search-field>
            <div class="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-2 rounded-xl bg-bg-field border border-border-subtle">
              @for (sub of filteredSubscriptions(); track sub.id) {
                @if (sub.id) {
                  <app-chip
                    [label]="sub.customName || sub.source?.name || sub.source?.url || 'Source'"
                    [selected]="isSubscriptionSelected(sub.id)"
                    (selectedChange)="toggleSubscription(sub.id, $event)"
                  ></app-chip>
                }
              }
              @if (filteredSubscriptions().length === 0) {
                <p class="text-xs text-text-tertiary py-1 px-1">
                  No sources match "{{ sourceSearch() }}".
                </p>
              }
            </div>
          }
        </div>

        <!-- Tags Selection -->
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2">
            <label for="custom-feed-tag-input" class="text-label text-text-primary"
              >Include tags</label
            >
            @if (selectedTags().length > 0) {
              <span class="text-xs text-text-tertiary">{{ selectedTags().length }} selected</span>
            }
          </div>
          <div class="flex items-center gap-2">
            <input
              id="custom-feed-tag-input"
              type="text"
              #newTagInput
              [ngModel]="tagSearch()"
              (ngModelChange)="tagSearch.set($event)"
              (keydown.enter)="
                $event.preventDefault(); addCustomTag(newTagInput.value); tagSearch.set(''); newTagInput.value = ''
              "
              placeholder="Search existing tags or type new + Enter..."
              class="flex-1 h-10 px-3 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-sm focus:outline-hidden focus:border-border-focus focus:shadow-focus-ring"
            />
            <app-button
              variant="secondary"
              size="sm"
              (click)="addCustomTag(newTagInput.value); tagSearch.set(''); newTagInput.value = ''"
            >
              Add
            </app-button>
          </div>
          @if (filteredSuggestedTags().length > 0) {
            <div class="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl bg-bg-field border border-border-subtle">
              @for (t of filteredSuggestedTags(); track t) {
                <app-chip
                  [label]="t"
                  [selected]="isTagSelected(t)"
                  (selectedChange)="toggleTag(t, $event)"
                ></app-chip>
              }
            </div>
          }
          @if (selectedTags().length > 0) {
            <div class="flex flex-wrap gap-1.5 pt-1 max-h-28 overflow-y-auto">
              @for (tag of selectedTags(); track tag) {
                <app-tag
                  [label]="tag"
                  tone="accent"
                  [removable]="true"
                  (remove)="removeTag(tag)"
                ></app-tag>
              }
            </div>
          }
        </div>

        <!-- Match mode + Delivery override -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1.5">
            <span class="text-label text-text-primary">Match mode</span>
            <app-segmented
              [options]="matchModeOptions"
              [value]="matchMode()"
              (valueChange)="matchMode.set($event)"
              ariaLabel="Match mode"
            ></app-segmented>
          </div>

          <div class="flex flex-col gap-1.5">
            <span class="text-label text-text-primary">Delivery override</span>
            <app-select
              [options]="deliveryOverrideOptions"
              [value]="deliveryOverride()"
              (valueChange)="deliveryOverride.set($event)"
            ></app-select>
          </div>
        </div>

        <!-- Per-feed Notifications -->
        <div class="rounded-xl border border-border-default bg-bg-field px-4 py-1">
          <app-setting-row
            title="Feed notifications"
            description="Receive notifications when new items enter this custom feed"
          >
            <app-toggle
              [checked]="notifyEnabled()"
              label="Toggle feed notifications"
              (checkedChange)="notifyEnabled.set($event)"
            ></app-toggle>
          </app-setting-row>

          @if (notifyEnabled()) {
            <div class="pb-4 pt-2 flex flex-col gap-2">
              <span class="text-xs font-medium text-text-secondary">Notification schedule</span>
              <app-segmented
                [options]="notifyModeOptions"
                [value]="notifyMode()"
                (valueChange)="notifyMode.set($event)"
                ariaLabel="Notification schedule"
              ></app-segmented>
            </div>
          }
        </div>

        <!-- Default Density -->
        <div class="flex flex-col gap-1.5">
          <span class="text-label text-text-primary">Default reading density</span>
          <app-segmented
            [options]="densityOptions"
            [value]="defaultDensity()"
            (valueChange)="defaultDensity.set($event)"
            ariaLabel="Default reading density"
          ></app-segmented>
        </div>

        @if (error()) {
          <app-alert tone="danger" [description]="error()!"></app-alert>
        }
      </div>

      <div footer class="w-full flex items-center justify-between gap-3">
        <div>
          @if (isEdit()) {
            <app-button
              variant="danger"
              size="md"
              [disabled]="deleting() || saving()"
              (click)="onDelete()"
            >
              {{ deleting() ? 'Deleting...' : 'Delete feed' }}
            </app-button>
          }
        </div>
        <div class="flex items-center gap-2">
          <app-button variant="ghost" size="md" (click)="onClose()">Cancel</app-button>
          <app-button
            variant="primary"
            size="md"
            [disabled]="!name.trim() || saving() || deleting()"
            (click)="onSave()"
          >
            {{ saving() ? 'Saving...' : isEdit() ? 'Save changes' : 'Create feed' }}
          </app-button>
        </div>
      </div>
    </app-modal>
  `,
})
export class FeedBuilderModalComponent {
  private feedsService = inject(FeedsService);
  private toast = inject(ToastService);

  open = input<boolean>(false);
  feed = input<CustomFeed | null>(null);
  subscriptions = input<FeedSubscription[]>([]);
  availableTags = input<string[]>([]);

  close = output<void>();
  saved = output<CustomFeed>();
  deleted = output<string>();

  readonly colorPresets = COLOR_PRESETS;
  readonly iconCatalog = FEED_ICON_CATALOG;
  readonly matchModeOptions: SegmentOption[] = [
    { label: 'Match ANY', value: 'ANY' },
    { label: 'Match ALL', value: 'ALL' },
  ];
  readonly deliveryOverrideOptions: SelectOption[] = [
    { label: 'Inherit from source', value: 'INHERIT' },
    { label: 'Individual items', value: 'INDIVIDUAL' },
    { label: 'Batch digest', value: 'DIGEST' },
    { label: 'Notice only', value: 'NOTICE' },
  ];
  readonly notifyModeOptions: SegmentOption[] = [
    { label: 'Instant', value: 'INSTANT' },
    { label: 'Daily Digest', value: 'DAILY_DIGEST' },
    { label: 'Alerts only', value: 'ALERTS_ONLY' },
  ];
  readonly densityOptions: SegmentOption[] = [
    { label: 'Compact', value: 'compact' },
    { label: 'Comfortable', value: 'comfortable' },
    { label: 'Magazine', value: 'magazine' },
  ];

  name = '';
  icon = signal<string>('layers');
  color = signal<string | null>('#10B981');
  iconSearch = signal<string>('');
  sourceSearch = signal<string>('');
  tagSearch = signal<string>('');
  selectedSubscriptionIds = signal<string[]>([]);
  selectedTags = signal<string[]>([]);
  matchMode = signal<'ANY' | 'ALL'>('ANY');
  deliveryOverride = signal<'INHERIT' | DeliveryMode>('INHERIT');
  notifyEnabled = signal<boolean>(false);
  notifyMode = signal<'INSTANT' | 'DAILY_DIGEST' | 'ALERTS_ONLY'>('INSTANT');
  defaultDensity = signal<'compact' | 'comfortable' | 'magazine'>('comfortable');

  saving = signal(false);
  deleting = signal(false);
  error = signal<string | null>(null);

  isEdit = computed(() => Boolean(this.feed()?.id));

  filteredIcons = computed(() => {
    const q = this.iconSearch().trim().toLowerCase();
    if (!q) return this.iconCatalog;
    return this.iconCatalog.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.label.toLowerCase().includes(q) ||
        i.keywords.toLowerCase().includes(q),
    );
  });

  filteredSubscriptions = computed(() => {
    const q = this.sourceSearch().trim().toLowerCase();
    const subs = this.subscriptions();
    if (!q) return subs;
    return subs.filter((s) =>
      `${s.customName || ''} ${s.source?.name || ''} ${s.source?.url || ''}`
        .toLowerCase()
        .includes(q),
    );
  });

  allSuggestedTags = computed(() => {
    const set = new Set<string>(this.availableTags());
    for (const sub of this.subscriptions()) {
      for (const t of sub.tags || []) set.add(t);
    }
    return Array.from(set).sort();
  });

  filteredSuggestedTags = computed(() => {
    const q = this.tagSearch().trim().toLowerCase();
    const all = this.allSuggestedTags();
    if (!q) return all;
    return all.filter((t) => t.toLowerCase().includes(q));
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const existing = this.feed();
      this.error.set(null);
      this.iconSearch.set('');
      this.sourceSearch.set('');
      this.tagSearch.set('');
      if (existing) {
        this.name = existing.name;
        this.icon.set(existing.icon || 'layers');
        this.color.set(existing.color ?? null);
        this.selectedSubscriptionIds.set([...(existing.subscriptionIds || [])]);
        this.selectedTags.set([...(existing.tags || [])]);
        this.matchMode.set(existing.matchMode || 'ANY');
        this.deliveryOverride.set(existing.deliveryOverride || 'INHERIT');
        this.notifyEnabled.set(Boolean(existing.notifyEnabled));
        this.notifyMode.set(existing.notifyMode || 'INSTANT');
        this.defaultDensity.set(existing.defaultDensity || 'comfortable');
      } else {
        this.name = '';
        this.icon.set('layers');
        this.color.set('#10B981');
        this.selectedSubscriptionIds.set([]);
        this.selectedTags.set([]);
        this.matchMode.set('ANY');
        this.deliveryOverride.set('INHERIT');
        this.notifyEnabled.set(false);
        this.notifyMode.set('INSTANT');
        this.defaultDensity.set('comfortable');
      }
    });
  }

  isSubscriptionSelected(id: string): boolean {
    return this.selectedSubscriptionIds().includes(id);
  }

  toggleSubscription(id: string, selected: boolean) {
    this.selectedSubscriptionIds.update((curr) =>
      selected ? (curr.includes(id) ? curr : [...curr, id]) : curr.filter((x) => x !== id),
    );
  }

  isTagSelected(tag: string): boolean {
    return this.selectedTags().includes(tag);
  }

  toggleTag(tag: string, selected: boolean) {
    this.selectedTags.update((curr) =>
      selected ? (curr.includes(tag) ? curr : [...curr, tag]) : curr.filter((x) => x !== tag),
    );
  }

  addCustomTag(raw: string) {
    const t = raw.trim().toLowerCase();
    if (t && !this.selectedTags().includes(t)) {
      this.selectedTags.update((curr) => [...curr, t]);
    }
  }

  removeTag(tag: string) {
    this.selectedTags.update((curr) => curr.filter((x) => x !== tag));
  }

  onClose() {
    this.close.emit();
  }

  async onSave() {
    const trimmed = this.name.trim();
    if (!trimmed) return;

    this.saving.set(true);
    this.error.set(null);

    const payload: CreateCustomFeedPayload = {
      name: trimmed,
      icon: this.icon() || 'layers',
      color: this.color(),
      subscriptionIds: this.selectedSubscriptionIds(),
      tags: this.selectedTags(),
      matchMode: this.matchMode(),
      deliveryOverride: this.deliveryOverride(),
      notifyEnabled: this.notifyEnabled(),
      notifyMode: this.notifyMode(),
      defaultDensity: this.defaultDensity(),
    };

    try {
      const existing = this.feed();
      const result = existing?.id
        ? await this.feedsService.updateCustomFeed(existing.id, payload)
        : await this.feedsService.createCustomFeed(payload);
      this.toast.success(existing?.id ? 'Custom feed updated' : 'Custom feed created', {
        description: result.name,
      });
      this.saved.emit(result);
    } catch (err: any) {
      const msg = err?.error?.message || err?.message || 'Could not save custom feed';
      this.error.set(msg);
    } finally {
      this.saving.set(false);
    }
  }

  async onDelete() {
    const existing = this.feed();
    if (!existing?.id) return;

    this.deleting.set(true);
    this.error.set(null);
    try {
      await this.feedsService.deleteCustomFeed(existing.id);
      this.toast.success('Custom feed deleted', { description: existing.name });
      this.deleted.emit(existing.id);
    } catch (err: any) {
      const msg = err?.error?.message || err?.message || 'Could not delete custom feed';
      this.error.set(msg);
    } finally {
      this.deleting.set(false);
    }
  }
}
