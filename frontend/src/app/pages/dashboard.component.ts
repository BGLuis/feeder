import {
  Component,
  inject,
  signal,
  OnInit,
  computed,
  ViewChild,
  ElementRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FeedsService, FeedSubscription, FeedStats } from '../core/services/feeds.service';
import { IntelligenceService, TrendingTopic } from '../core/services/intelligence.service';
import { ToastService } from '../core/services/toast.service';
import { RouterLink } from '@angular/router';
import { LucidePlus, LucideFlame, LucideLayers, LucideArrowUpRight } from '@lucide/angular';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { StatCardComponent } from '../ui/molecules/stat-card.component';
import { SubscriptionRowComponent } from '../ui/molecules/subscription-row.component';
import { EmptyStateComponent } from '../ui/molecules/empty-state.component';
import { SkeletonComponent } from '../ui/molecules/skeleton.component';
import { SearchFieldComponent } from '../ui/atoms/search-field.component';
import { ChipComponent } from '../ui/atoms/chip.component';
import { TagComponent } from '../ui/atoms/tag.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { ModalComponent } from '../ui/organisms/modal.component';
import { CodeEditorComponent, CodeTemplate } from '../ui/atoms/code-editor.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    LucidePlus,
    LucideFlame,
    LucideLayers,
    LucideArrowUpRight,
    PageHeaderComponent,
    StatCardComponent,
    SubscriptionRowComponent,
    EmptyStateComponent,
    SkeletonComponent,
    SearchFieldComponent,
    ChipComponent,
    TagComponent,
    ButtonComponent,
    BadgeComponent,
    AlertComponent,
    ModalComponent,
    CodeEditorComponent,
    TranslatePipe,
  ],
  template: `
    <div class="max-w-6xl mx-auto">
      <!-- Page Header -->
      <app-page-header
        [title]="'DASHBOARD.TITLE' | translate"
        [subtitle]="
          loading()
            ? ('DASHBOARD.LOADING_SUBTITLE' | translate)
            : ('DASHBOARD.SUBTITLE' | translate: { sources: sourcesCount(), tags: tagsCount() })
        "
      >
        <div actions class="flex flex-wrap items-center gap-2.5">
          <a routerLink="/feeds/new">
            <app-button variant="secondary" size="md">
              <svg lucideLayers class="w-4 h-4"></svg>
              <span>{{ 'DASHBOARD.NEW_CUSTOM_FEED' | translate }}</span>
            </app-button>
          </a>
          <a routerLink="/discover">
            <app-button variant="primary" size="md">
              <svg lucidePlus class="w-4 h-4"></svg>
              <span>{{ 'NAV.DISCOVER' | translate }}</span>
            </app-button>
          </a>
        </div>
      </app-page-header>

      <!-- 4 Stat Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
        <app-stat-card
          [label]="'DASHBOARD.STAT_UNREAD_TODAY' | translate"
          [value]="loading() ? '—' : unreadCount()"
          link="/reader"
          [linkText]="'DASHBOARD.OPEN_TIMELINE' | translate"
          emphasis="highlight"
          [description]="'DASHBOARD.STAT_UNREAD_DESC' | translate"
        ></app-stat-card>

        <app-stat-card
          [label]="'DASHBOARD.STAT_ACTIVE_SUBS' | translate"
          [value]="loading() ? '—' : sourcesCount()"
          link="/discover"
          [linkText]="'DASHBOARD.ADD_ANOTHER_SOURCE' | translate"
          [description]="'DASHBOARD.STAT_ACTIVE_SUBS_DESC' | translate"
        ></app-stat-card>

        <app-stat-card
          [label]="'DASHBOARD.STAT_TAGS' | translate"
          [value]="loading() ? '—' : tagsCount()"
          link="/reader"
          [linkText]="'DASHBOARD.FILTER_TIMELINE' | translate"
          [description]="'DASHBOARD.STAT_TAGS_DESC' | translate"
        ></app-stat-card>

        <app-stat-card
          [label]="'DASHBOARD.STAT_SAVED' | translate"
          [value]="loading() ? '—' : savedCount()"
          link="/reader"
          [linkText]="'DASHBOARD.VIEW_SAVED' | translate"
          [description]="'DASHBOARD.STAT_SAVED_DESC' | translate"
        ></app-stat-card>
      </div>

      <!-- Trending Now Burst Strip -->
      @if (trending().length > 0) {
        <section class="mb-10">
          <div class="flex items-center justify-between gap-4 mb-4">
            <div class="flex items-center gap-2">
              <svg lucideFlame class="w-5 h-5 text-icon-accent" aria-hidden="true"></svg>
              <h2 class="text-heading-h2 font-medium text-text-primary tracking-tight">
                {{ 'DASHBOARD.TRENDING_NOW' | translate }}
              </h2>
            </div>
            <a
              routerLink="/reader"
              [queryParams]="{ trending: '1' }"
              class="text-xs font-medium text-text-accent hover:underline inline-flex items-center gap-1"
            >
              <span>{{ 'DASHBOARD.VIEW_TRENDING_TIMELINE' | translate }}</span>
              <svg lucideArrowUpRight class="w-3.5 h-3.5"></svg>
            </a>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            @for (topic of trending().slice(0, 4); track topic.term) {
              <a
                routerLink="/reader"
                [queryParams]="{ search: topic.term }"
                class="rounded-2xl border border-border-default bg-bg-surface p-4 hover:border-border-strong hover:shadow-elevation-2 transition-all flex flex-col justify-between gap-3 group"
              >
                <div class="flex items-start justify-between gap-2">
                  <span class="text-heading-h3 font-medium text-text-primary group-hover:text-text-accent transition-colors truncate">
                    {{ topic.term }}
                  </span>
                  <app-badge
                    [label]="topic.burstMultiplier.toFixed(1) + '×'"
                    tone="accent"
                  ></app-badge>
                </div>
                <div class="flex items-center justify-between text-xs text-text-tertiary">
                  <span>{{ 'DASHBOARD.TRENDING_SOURCES' | translate: { count: topic.sourcesCount } }}</span>
                  <span class="font-mono">z={{ topic.zScore.toFixed(1) }}</span>
                </div>
              </a>
            }
          </div>
        </section>
      }

      <!-- Your Sources Section -->
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="flex items-center gap-2.5">
            <h2 class="text-heading-h2 font-medium text-text-primary tracking-tight">
              {{ 'DASHBOARD.YOUR_SOURCES' | translate }}
            </h2>
            @if (!loading()) {
              <app-badge [label]="String(feeds().length)" tone="neutral"></app-badge>
            }
          </div>

          <div class="w-full sm:w-72">
            <app-search-field
              [(value)]="searchQuery"
              [placeholder]="'DASHBOARD.SEARCH_SOURCES' | translate"
            ></app-search-field>
          </div>
        </div>

        <!-- Tag Chips -->
        @if (tags().length > 0) {
          <div
            #tagContainer
            (mousedown)="startDrag($event)"
            (mouseleave)="stopDrag()"
            (mouseup)="stopDrag()"
            (mousemove)="onDrag($event)"
            class="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide cursor-grab active:cursor-grabbing select-none"
          >
            <app-chip
              [label]="'COMMON.ALL' | translate"
              [count]="feeds().length"
              [selected]="selectedTag() === null"
              (click)="selectedTag.set(null)"
            ></app-chip>

            @for (tag of tags(); track tag) {
              <app-chip
                [label]="tag"
                [count]="tagCount(tag)"
                [selected]="selectedTag() === tag"
                (click)="selectedTag.set(tag)"
              ></app-chip>
            }
          </div>
        }

        <!-- Content: Skeleton / Error / Empty / List -->
        @if (loading()) {
          <div class="space-y-3">
            <app-skeleton variant="row"></app-skeleton>
            <app-skeleton variant="row"></app-skeleton>
            <app-skeleton variant="row"></app-skeleton>
          </div>
        } @else if (error()) {
          <app-alert tone="danger" [title]="'COMMON.ERROR_LOADING_FEEDS' | translate" [description]="error()!">
            <div class="mt-3">
              <app-button variant="secondary" size="sm" (click)="loadFeeds()">
                {{ 'COMMON.RETRY' | translate }}
              </app-button>
            </div>
          </app-alert>
        } @else if (feeds().length === 0) {
          <app-empty-state
            [title]="'DASHBOARD.EMPTY_TITLE' | translate"
            [description]="'DASHBOARD.EMPTY_DESC' | translate"
          >
            <div action>
              <a routerLink="/discover">
                <app-button variant="primary" size="md">
                  {{ 'DASHBOARD.ADD_FIRST_SOURCE' | translate }}
                </app-button>
              </a>
            </div>
          </app-empty-state>
        } @else {
          <div
            class="rounded-2xl border border-border-default bg-bg-surface overflow-hidden shadow-elevation-1 divide-y divide-border-subtle"
          >
            @for (feed of filteredFeeds(); track feed.id || feed.source?.url) {
              <app-subscription-row
                class="rise-in block"
                [style.--i]="$index < 8 ? $index : 8"
                [feed]="feed"
                (refresh)="refreshFeed($event)"
                (edit)="openEditModal($event)"
                (delete)="deleteSubscription($event)"
              ></app-subscription-row>
            }

            @if (filteredFeeds().length === 0) {
              <div class="p-8 text-center text-text-tertiary text-sm">
                {{ 'DASHBOARD.NO_SOURCES_FOR_TAG' | translate }}
              </div>
            }
          </div>
        }
      </div>
    </div>

    <!-- Edit Source Modal -->
    <app-modal
      [open]="editingFeed() !== null"
      [title]="'FEED.EDIT_FEED' | translate"
      [subtitle]="'DASHBOARD.EDIT_SUBTITLE' | translate"
      (close)="closeEditModal()"
    >
      <div class="flex flex-col gap-5 py-2">
        <!-- Feed Name -->
        <div class="flex flex-col gap-1.5">
          <label for="edit-feed-name" class="text-label text-text-primary">
            {{ 'DASHBOARD.SOURCE_NAME' | translate }}
          </label>
          <input
            id="edit-feed-name"
            #editNameInput
            type="text"
            [value]="editingFeed()?.customName || editingFeed()?.source?.name || ''"
            class="w-full h-10 px-3 bg-bg-field border border-border-default rounded-lg text-text-primary text-sm focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors"
          />
        </div>

        <!-- Tags Input -->
        <div class="flex flex-col gap-1.5">
          <label for="edit-feed-tags" class="text-label text-text-primary">
            {{ 'DASHBOARD.TAGS' | translate }}
            <span class="text-text-tertiary text-xs font-normal ml-1">
              {{ 'DASHBOARD.TAGS_HINT' | translate }}
            </span>
          </label>
          <div
            class="flex flex-wrap items-center gap-2 p-2 bg-bg-field border border-border-default rounded-lg min-h-[44px] focus-within:border-border-focus focus-within:shadow-focus-ring transition-colors"
          >
            @for (tag of editCurrentTags(); track tag) {
              <app-tag
                [label]="tag"
                tone="accent"
                [removable]="true"
                (remove)="removeEditTag(tag)"
              ></app-tag>
            }
            <input
              id="edit-feed-tags"
              type="text"
              #editTagsInput
              (keydown.enter)="
                $event.preventDefault();
                addEditTag(editTagsInput.value);
                editTagsInput.value = ''
              "
              (keydown.comma)="
                $event.preventDefault();
                addEditTag(editTagsInput.value);
                editTagsInput.value = ''
              "
              (blur)="addEditTag(editTagsInput.value); editTagsInput.value = ''"
              [placeholder]="'DASHBOARD.ADD_TAG_PLACEHOLDER' | translate"
              class="flex-1 min-w-[100px] bg-transparent border-none focus:outline-none text-text-primary placeholder:text-text-tertiary text-sm px-1 py-0.5"
            />
          </div>
        </div>

        <!-- Source URL -->
        <div class="flex flex-col gap-1.5">
          <label for="edit-feed-source-url" class="text-label text-text-primary">
            {{ 'DASHBOARD.SOURCE_URL' | translate }}
          </label>
          <input
            id="edit-feed-source-url"
            #editUrlInput
            type="text"
            [value]="editingFeed()?.source?.url || ''"
            class="w-full h-10 px-3 bg-bg-field border border-border-default rounded-lg text-text-primary font-mono text-xs focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors"
          />
        </div>

        <!-- Advanced Selectors -->
        <div class="flex flex-col gap-1.5">
          <span id="edit-feed-selectors-label" class="text-label text-text-primary">
            {{ 'DASHBOARD.ADVANCED_SELECTORS' | translate }}
          </span>
          <app-code-editor
            aria-labelledby="edit-feed-selectors-label"
            title="HTML Selectors"
            language="json"
            height="180px"
            [code]="tempSelectorsJson"
            [templates]="selectorTemplates"
            (codeChange)="tempSelectorsJson = $event"
          ></app-code-editor>
          <p class="text-xs text-text-tertiary">{{ 'DASHBOARD.SELECTORS_HINT' | translate }}</p>
        </div>
      </div>

      <div footer class="flex items-center gap-3">
        <app-button (click)="closeEditModal()" variant="ghost" size="md">
          {{ 'COMMON.CANCEL' | translate }}
        </app-button>
        <app-button
          (click)="saveEdit(editNameInput.value, editUrlInput.value, tempSelectorsJson)"
          [disabled]="isSaving()"
          variant="primary"
          size="md"
        >
          @if (isSaving()) {
            <span
              class="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1.5"
            ></span>
            {{ 'COMMON.SAVING' | translate }}
          } @else {
            {{ 'COMMON.SAVE_CHANGES' | translate }}
          }
        </app-button>
      </div>
    </app-modal>
  `,
})
export class DashboardComponent implements OnInit {
  readonly String = String;

  private feedsService = inject(FeedsService);
  private intelligenceService = inject(IntelligenceService, { optional: true });
  private toast = inject(ToastService);
  private translate = inject(TranslateService);

  feeds = signal<FeedSubscription[]>([]);
  stats = signal<FeedStats | null>(null);
  trending = signal<TrendingTopic[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);
  selectedTag = signal<string | null>(null);
  searchQuery = signal('');

  editingFeed = signal<FeedSubscription | null>(null);
  isSaving = signal(false);

  @ViewChild('tagContainer') tagContainer?: ElementRef;
  private isDragging = false;
  private startX = 0;
  private scrollLeft = 0;

  tempSelectorsJson = '';
  editCurrentTags = signal<string[]>([]);

  selectorTemplates: CodeTemplate[] = [
    { name: 'Standard RSS (Clear)', code: '' },
    {
      name: 'Simple Article',
      code: '{\n  "title": "h1",\n  "content": ".article-body",\n  "author": ".author-name"\n}',
    },
    {
      name: 'List + @attr',
      code: '{\n  "item": "article.post",\n  "title": "h2",\n  "url": "h2 a@href",\n  "imageUrl": "img@src",\n  "date": "time@datetime"\n}',
    },
  ];

  tags = computed(() => {
    const allTags = new Set(
      this.feeds().flatMap((f) => (f.tags && f.tags.length > 0 ? f.tags : ['default'])),
    );
    return Array.from(allTags).sort();
  });

  sourcesCount = computed(() => this.stats()?.sourcesCount ?? this.feeds().length);
  tagsCount = computed(() => this.stats()?.tagsCount ?? this.tags().length);
  unreadCount = computed(() => this.stats()?.unreadCount ?? 0);
  savedCount = computed(() => this.stats()?.savedCount ?? 0);

  filteredFeeds = computed(() => {
    let feeds = this.feeds();
    const tag = this.selectedTag();
    const q = this.searchQuery().toLowerCase();

    if (tag) {
      feeds = feeds.filter((f) =>
        (f.tags && f.tags.length > 0 ? f.tags : ['default']).includes(tag),
      );
    }

    if (q) {
      feeds = feeds.filter(
        (f) =>
          (f.customName || '').toLowerCase().includes(q) ||
          (f.source?.name || '').toLowerCase().includes(q) ||
          (f.source?.url || '').toLowerCase().includes(q),
      );
    }

    return feeds;
  });

  async ngOnInit() {
    await Promise.all([this.loadFeeds(), this.loadStats(), this.loadTrending()]);
  }

  private async loadStats() {
    try {
      const s = await this.feedsService.getStats?.();
      if (s) this.stats.set(s);
    } catch {
      /* optional overview metadata */
    }
  }

  private async loadTrending() {
    try {
      const t = await this.intelligenceService?.getTrending?.();
      if (Array.isArray(t)) this.trending.set(t);
    } catch {
      /* optional overview metadata */
    }
  }

  tagCount(tag: string): number | undefined {
    const perTag = this.stats()?.perTagCounts?.find((p) => p.tag === tag);
    if (perTag) return perTag.count;
    return this.feeds().filter((f) =>
      (f.tags && f.tags.length > 0 ? f.tags : ['default']).includes(tag),
    ).length;
  }

  addEditTag(tagValue: string) {
    const tag = tagValue.trim().toLowerCase();
    if (tag && !this.editCurrentTags().includes(tag)) {
      this.editCurrentTags.update((tags) => [...tags, tag]);
    }
  }

  removeEditTag(tagToRemove: string) {
    this.editCurrentTags.update((tags) => tags.filter((t) => t !== tagToRemove));
  }

  startDrag(e: MouseEvent) {
    this.isDragging = true;
    const el = this.tagContainer?.nativeElement;
    if (!el) return;
    this.startX = e.pageX - el.offsetLeft;
    this.scrollLeft = el.scrollLeft;
  }

  stopDrag() {
    this.isDragging = false;
  }

  onDrag(e: MouseEvent) {
    if (!this.isDragging) return;
    e.preventDefault();
    const el = this.tagContainer?.nativeElement;
    if (!el) return;
    const x = e.pageX - el.offsetLeft;
    const walk = (x - this.startX) * 1.5;
    el.scrollLeft = this.scrollLeft - walk;
  }

  async loadFeeds() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const data = await this.feedsService.getSubscriptions();
      this.feeds.set(data || []);
    } catch (err: any) {
      console.error('Falha ao carregar feeds', err);
      this.error.set(err?.message || this.t('COMMON.ERROR_LOADING_FEEDS_DESC', 'Could not load feeds.'));
      this.feeds.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  openEditModal(feed: FeedSubscription) {
    this.editingFeed.set(feed);
    this.tempSelectorsJson = this.getSelectorsJson(feed);
    this.editCurrentTags.set(feed.tags && feed.tags.length > 0 ? feed.tags : ['default']);
  }

  closeEditModal() {
    this.editingFeed.set(null);
  }

  async refreshFeed(feed: FeedSubscription) {
    const name = feed.customName || feed.source?.name || 'feed';
    try {
      await this.toast.promise(this.feedsService.refreshSubscription(feed.id!), {
        loading: this.t('DASHBOARD.SYNCING_SOURCE', `Queuing sync for ${name}…`, { name }),
        success: this.t('DASHBOARD.QUEUED_SOURCE', `${name} queued for sync`, { name }),
        error: this.t('DASHBOARD.SYNC_ERROR', `Could not sync ${name}`, { name }),
      });
    } catch (e) {
      console.error('Failed to force sync', e);
    }
  }

  getSelectorsJson(feed: FeedSubscription | null): string {
    if (!feed || !feed.source || !feed.source.selectors) return '';
    const sel = feed.source.selectors;
    if (typeof sel === 'string') {
      try {
        const parsed = JSON.parse(sel);
        return JSON.stringify(parsed, null, 2);
      } catch {
        return sel;
      }
    }
    return JSON.stringify(sel, null, 2);
  }

  async saveEdit(newName: string, newUrl: string, newSelectorsStr: string) {
    const feed = this.editingFeed();
    if (!feed) return;

    let selectorsObj: Record<string, unknown> | null | undefined = undefined;
    if (newSelectorsStr && newSelectorsStr.trim() !== '') {
      try {
        selectorsObj = JSON.parse(newSelectorsStr);
      } catch {
        this.toast.error(this.t('DASHBOARD.INVALID_JSON', 'Invalid JSON format in Selectors field.'));
        return;
      }
    } else if (newSelectorsStr.trim() === '') {
      selectorsObj = null;
    }

    this.isSaving.set(true);
    try {
      const tagsArray = this.editCurrentTags();
      await this.feedsService.updateSubscription(feed.id!, {
        customName: newName,
        tags: tagsArray.length > 0 ? tagsArray : ['default'],
        url: newUrl,
        selectors: selectorsObj,
      });
      await this.loadFeeds();
      this.closeEditModal();
      this.toast.success(this.t('DASHBOARD.FEED_UPDATED', 'Source updated'), {
        description: newName || feed.source?.name,
      });
    } catch (e) {
      console.error(e);
      this.toast.error(this.t('DASHBOARD.SAVE_ERROR', 'Could not save changes'), {
        description: this.t('DASHBOARD.SAVE_ERROR_DESC', 'Your edits were not applied.'),
      });
    } finally {
      this.isSaving.set(false);
    }
  }

  async deleteSubscription(feed: FeedSubscription) {
    const id = feed.id!;
    const name = feed.customName || feed.source?.name || 'Subscription';
    const snapshot = this.feeds();
    this.feeds.update((list) => list.filter((f) => f.id !== id));

    let undone = false;
    this.toast.info(this.t('DASHBOARD.SUB_REMOVED', 'Subscription removed'), {
      description: name,
      duration: 5000,
      action: {
        label: this.t('COMMON.UNDO', 'Undo'),
        run: () => {
          undone = true;
          this.feeds.set(snapshot);
        },
      },
    });

    setTimeout(async () => {
      if (undone) return;
      try {
        await this.feedsService.deleteSubscription(id);
      } catch (err) {
        console.error('Failed to delete', err);
        this.feeds.set(snapshot);
        this.toast.error(this.t('DASHBOARD.DELETE_ERROR', 'Could not remove subscription'), {
          description: name,
        });
      }
    }, 5000);
  }

  private t(key: string, fallback: string, params?: Record<string, unknown>): string {
    const res = this.translate.instant(key, params);
    return !res || res === key ? fallback : res;
  }
}
