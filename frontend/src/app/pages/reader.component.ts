import {
  Component,
  inject,
  signal,
  computed,
  OnInit,
  OnDestroy,
  ViewChild,
  ElementRef,
  HostListener,
  Injector,
  afterNextRender,
  linkedSignal,
  type WritableSignal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import {
  FeedsService,
  ArticleItem,
  ArticleFeedback,
  ArticlesView,
} from '../core/services/feeds.service';
import { IntelligenceService, StoryClusterResponse, TrendingTopic } from '../core/services/intelligence.service';
import { WatchlistService } from '../core/services/watchlist.service';
import { ThemeService } from '../core/theme.service';
import { ToastService } from '../core/services/toast.service';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import {
  LucideRefreshCw,
  LucideCheckCheck,
  LucideFlame,
  LucideLayers,
  LucideExternalLink,
  LucideSearch,
} from '@lucide/angular';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { ArticleCardComponent, ArticleDensity } from '../ui/molecules/article-card.component';
import { DigestBatchCardComponent } from '../ui/molecules/digest-batch-card.component';
import { UpdateNoticeCardComponent } from '../ui/molecules/update-notice-card.component';
import { EmptyStateComponent } from '../ui/molecules/empty-state.component';
import { SkeletonComponent } from '../ui/molecules/skeleton.component';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { SearchFieldComponent } from '../ui/atoms/search-field.component';
import { SegmentedComponent, SegmentOption } from '../ui/atoms/segmented.component';
import { ChipComponent } from '../ui/atoms/chip.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { ModalComponent } from '../ui/organisms/modal.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

type Density = 'compact' | 'comfortable' | 'magazine';
type ViewFilter = ArticlesView;

interface ArticleGroup {
  label: string;
  items: ArticleItem[];
}

const DENSITY_KEY = 'feeder_reader_density';
const READ_KEY = 'feeder_read_articles';
const SAVED_KEY = 'feeder_saved_articles';
const IMPORT_MAX = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const SHORTCUTS = [
  { key: 'j', label: 'TIMELINE.SHORTCUT_NEXT' },
  { key: 'k', label: 'TIMELINE.SHORTCUT_PREVIOUS' },
  { key: 'o', label: 'TIMELINE.SHORTCUT_OPEN' },
  { key: 'm', label: 'TIMELINE.SHORTCUT_READ' },
  { key: 's', label: 'TIMELINE.SHORTCUT_SAVE' },
  { key: '/', label: 'TIMELINE.SHORTCUT_SEARCH' },
  { key: '?', label: 'TIMELINE.SHORTCUT_HELP' },
];

@Component({
  selector: 'app-reader',
  standalone: true,
  imports: [
    CommonModule,
    LucideRefreshCw,
    LucideCheckCheck,
    LucideFlame,
    LucideLayers,
    LucideExternalLink,
    LucideSearch,
    PageHeaderComponent,
    ArticleCardComponent,
    DigestBatchCardComponent,
    UpdateNoticeCardComponent,
    EmptyStateComponent,
    SkeletonComponent,
    BadgeComponent,
    SearchFieldComponent,
    SegmentedComponent,
    ChipComponent,
    ButtonComponent,
    AlertComponent,
    ModalComponent,
    TranslatePipe,
  ],
  template: `
    <div class="max-w-[768px] mx-auto">
      <!-- Page Header -->
      <app-page-header
        [title]="'TIMELINE.TITLE' | translate"
        [subtitle]="headerSubtitle()"
      >
        <div actions class="flex flex-wrap items-center gap-2">
          @if (canMarkAllRead()) {
            <app-button
              (click)="markAllRead()"
              [disabled]="loading() || nothingToMark()"
              variant="secondary"
              size="md"
            >
              <svg lucideCheckCheck class="w-4 h-4" aria-hidden="true"></svg>
              <span>{{ 'TIMELINE.MARK_ALL_READ' | translate }}</span>
            </app-button>
          }
          <app-button
            (click)="refresh(true)"
            [disabled]="loading()"
            variant="secondary"
            size="md"
          >
            <svg
              lucideRefreshCw
              class="w-4 h-4"
              [class.animate-spin-sync]="loading()"
            ></svg>
            <span>{{ 'COMMON.REFRESH' | translate }}</span>
          </app-button>
        </div>
      </app-page-header>

      <!-- Controls: Search + View filter + Density (single Figma row) -->
      <div class="flex flex-col lg:flex-row lg:items-center gap-3 mb-3">
        <div class="flex-1 min-w-0">
          <app-search-field
            [value]="searchQuery()"
            (valueChange)="onSearch($event)"
            [placeholder]="'TIMELINE.SEARCH_PLACEHOLDER' | translate"
          ></app-search-field>
        </div>

        <div class="flex items-center justify-between lg:justify-end gap-2.5 flex-wrap shrink-0">
          <app-segmented
            [options]="viewOptions()"
            [value]="view()"
            (valueChange)="setView($event)"
            [ariaLabel]="'TIMELINE.VIEW_FILTER' | translate"
          ></app-segmented>

          <app-segmented
            [options]="densityOptions()"
            [value]="density()"
            (valueChange)="setDensity($event)"
            [ariaLabel]="'TIMELINE.DENSITY_TOGGLE' | translate"
          ></app-segmented>
        </div>
      </div>

      <!-- Tag Rail -->
      <div class="mb-2.5 flex flex-col gap-2">
        @if (tagFilterOpen() || tagSearch()) {
          <div class="w-full sm:w-64">
            <app-search-field
              [(value)]="tagSearch"
              [placeholder]="'TIMELINE.FILTER_TAGS' | translate"
              [showShortcut]="false"
            ></app-search-field>
          </div>
        }

        <div
          #tagContainer
          (mousedown)="startDrag($event)"
          (mouseleave)="stopDrag()"
          (mouseup)="stopDrag()"
          (mousemove)="onDrag($event)"
          class="flex items-center gap-2 pb-1 select-none"
          [class]="tagsExpanded() ? 'flex-wrap' : 'overflow-x-auto scrollbar-hide cursor-grab active:cursor-grabbing'"
        >
          <app-chip
            [label]="'TIMELINE.ALL_NEWS' | translate"
            [count]="articles().length > 0 ? articles().length : undefined"
            [selected]="!selectedTag() && !trendingOnly()"
            (click)="selectAllNews()"
          ></app-chip>

          @for (tag of filteredTags(); track tag) {
            <app-chip
              [label]="tag"
              [count]="tagCount(tag)"
              [selected]="selectedTag() === tag"
              (click)="selectTag(tag)"
            ></app-chip>
          }

          @if (tags().length > 0) {
            <button
              type="button"
              (click)="tagFilterOpen.set(!tagFilterOpen())"
              [title]="'TIMELINE.FILTER_TAGS' | translate"
              [attr.aria-label]="'TIMELINE.FILTER_TAGS' | translate"
              class="w-7 h-7 rounded-full border border-border-default bg-bg-surface text-icon-tertiary hover:text-text-primary hover:border-border-strong flex items-center justify-center shrink-0 transition-colors"
              [class.border-border-accent]="tagFilterOpen() || tagSearch()"
              [class.text-text-accent]="tagFilterOpen() || tagSearch()"
            >
              <svg lucideSearch class="w-3.5 h-3.5"></svg>
            </button>
          }

          @if (tags().length > 4) {
            <button
              type="button"
              (click)="tagsExpanded.set(!tagsExpanded())"
              class="text-xs font-medium text-text-accent hover:underline whitespace-nowrap shrink-0 px-1"
            >
              {{ tagsExpanded() ? ('COMMON.CLOSE' | translate) : ('COMMON.ALL' | translate) }}
            </button>
          }
        </div>
      </div>

      <!-- Intelligence Bar (Group similar + Trending + For You status) -->
      <div class="mb-6 flex flex-wrap items-center gap-2">
        <app-chip
          [label]="'TIMELINE.GROUP_SIMILAR' | translate"
          [selected]="groupSimilar()"
          (selectedChange)="toggleGroupSimilar($event)"
        >
          <svg leading lucideLayers class="w-3.5 h-3.5" aria-hidden="true"></svg>
        </app-chip>

        <app-chip
          [label]="trendingChipLabel()"
          [count]="trendingChipCount()"
          [selected]="trendingOnly()"
          (click)="toggleTrending()"
        >
          <svg leading lucideFlame class="w-3.5 h-3.5" aria-hidden="true"></svg>
        </app-chip>

        @if (view() === 'for_you') {
          <app-badge
            class="ml-auto"
            [label]="'TIMELINE.VIEW_FOR_YOU' | translate"
            tone="accent"
            [dot]="true"
          ></app-badge>
        }
      </div>

      <!-- Loading skeletons -->
      @if (loading() && articles().length === 0) {
        <div class="space-y-4">
          <app-skeleton variant="article"></app-skeleton>
          <app-skeleton variant="article"></app-skeleton>
          <app-skeleton variant="article"></app-skeleton>
        </div>
      } @else if (error() && articles().length === 0) {
        <app-alert tone="danger" [title]="'COMMON.ERROR_LOADING_ARTICLES' | translate" [description]="error()!">
          <div class="mt-3">
            <app-button variant="secondary" size="sm" (click)="loadArticles(true)">
              {{ 'COMMON.RETRY' | translate }}
            </app-button>
          </div>
        </app-alert>
      } @else if (visibleGroups().length === 0) {
        <app-empty-state
          [title]="emptyTitle()"
          [description]="emptyDescription()"
        >
          <div action>
            @if (view() === 'all') {
              <app-button (click)="refresh(true)" variant="primary" size="md">
                {{ 'COMMON.SYNC_NOW' | translate }}
              </app-button>
            } @else {
              <app-button (click)="setView('all')" variant="primary" size="md">
                {{ 'TIMELINE.SHOW_ALL_ARTICLES' | translate }}
              </app-button>
            }
          </div>
        </app-empty-state>
      } @else {
        @for (group of visibleGroups(); track group.label) {
          <section class="mb-8">
            <h2 class="text-overline uppercase text-text-tertiary mb-3 pl-1 font-semibold tracking-wider">
              {{ group.label }}
            </h2>

            @if (density() === 'compact') {
              <div
                class="rounded-2xl border border-border-default overflow-hidden bg-bg-surface divide-y divide-border-subtle shadow-elevation-1"
              >
                @for (article of group.items; track article.id) {
                  @switch (article.kind) {
                    @case ('DIGEST') {
                      <app-digest-batch-card
                        class="rise-in block"
                        [style.--i]="$index < 8 ? $index : 8"
                        [article]="article"
                        [selected]="article.id === selectedId()"
                        [isRead]="isRead(article.id)"
                        [isSaved]="isSaved(article.id)"
                        [brandColor]="brandColor(article)"
                        [openInNewTab]="openInNewTab()"
                        (viewAll)="openDigestPreview($event)"
                        (markRead)="toggleRead($event)"
                        (toggleSave)="toggleSaved($event)"
                      ></app-digest-batch-card>
                    }
                    @case ('NOTICE') {
                      <app-update-notice-card
                        class="rise-in block"
                        [style.--i]="$index < 8 ? $index : 8"
                        [article]="article"
                        [selected]="article.id === selectedId()"
                        [isRead]="isRead(article.id)"
                        [brandColor]="brandColor(article)"
                        [openInNewTab]="openInNewTab()"
                        (openSource)="markRead($event)"
                        (markRead)="toggleRead($event)"
                      ></app-update-notice-card>
                    }
                    @default {
                      <app-article-card
                        class="rise-in block"
                        [style.--i]="$index < 8 ? $index : 8"
                        [article]="article"
                        [selected]="article.id === selectedId()"
                        density="compact"
                        [isRead]="isRead(article.id)"
                        [isSaved]="isSaved(article.id)"
                        [brandColor]="brandColor(article)"
                        [openInNewTab]="openInNewTab()"
                        (markRead)="toggleRead($event)"
                        (toggleSave)="toggleSaved($event)"
                        (openLink)="isRead($event.id) || toggleRead($event)"
                        (feedbackChange)="onFeedback($event)"
                        (watchDiff)="onWatchDiff($event)"
                        (openCluster)="onOpenCluster($event)"
                      ></app-article-card>
                    }
                  }
                }
              </div>
            } @else {
              <div class="space-y-4">
                @for (article of group.items; track article.id) {
                  @switch (article.kind) {
                    @case ('DIGEST') {
                      <app-digest-batch-card
                        class="rise-in block"
                        [style.--i]="$index < 8 ? $index : 8"
                        [article]="article"
                        [selected]="article.id === selectedId()"
                        [isRead]="isRead(article.id)"
                        [isSaved]="isSaved(article.id)"
                        [brandColor]="brandColor(article)"
                        [openInNewTab]="openInNewTab()"
                        (viewAll)="openDigestPreview($event)"
                        (markRead)="toggleRead($event)"
                        (toggleSave)="toggleSaved($event)"
                      ></app-digest-batch-card>
                    }
                    @case ('NOTICE') {
                      <app-update-notice-card
                        class="rise-in block"
                        [style.--i]="$index < 8 ? $index : 8"
                        [article]="article"
                        [selected]="article.id === selectedId()"
                        [isRead]="isRead(article.id)"
                        [brandColor]="brandColor(article)"
                        [openInNewTab]="openInNewTab()"
                        (openSource)="markRead($event)"
                        (markRead)="toggleRead($event)"
                      ></app-update-notice-card>
                    }
                    @default {
                      <app-article-card
                        class="rise-in block"
                        [style.--i]="$index < 8 ? $index : 8"
                        [article]="article"
                        [selected]="article.id === selectedId()"
                        [density]="density()"
                        [isRead]="isRead(article.id)"
                        [isSaved]="isSaved(article.id)"
                        [brandColor]="brandColor(article)"
                        [openInNewTab]="openInNewTab()"
                        (markRead)="toggleRead($event)"
                        (toggleSave)="toggleSaved($event)"
                        (openLink)="isRead($event.id) || toggleRead($event)"
                        (feedbackChange)="onFeedback($event)"
                        (watchDiff)="onWatchDiff($event)"
                        (openCluster)="onOpenCluster($event)"
                      ></app-article-card>
                    }
                  }
                }
              </div>
            }
          </section>
        }

        <div #scrollAnchor class="flex justify-center pt-4 h-12">
          @if (loading() && hasMore()) {
            <svg
              lucideRefreshCw
              class="w-5 h-5 animate-spin text-icon-secondary"
            ></svg>
          }
        </div>
      }
    </div>

    <!-- Digest Batch Items Modal -->
    <app-modal
      [open]="digestPreview() !== null"
      [title]="digestPreview()?.title || ('DIGEST.BADGE' | translate)"
      [subtitle]="'DIGEST.ITEMS_COUNT' | translate: { count: digestPreview()?.batchItems?.length || 0 }"
      (close)="digestPreview.set(null)"
    >
      <div class="space-y-3">
        <app-search-field
          [(value)]="digestSearch"
          [placeholder]="'COMMON.SEARCH' | translate"
        ></app-search-field>

        <div class="max-h-96 overflow-y-auto divide-y divide-border-subtle border border-border-default rounded-xl">
          @for (item of filteredDigestItems(); track item.url + $index) {
            <a
              [href]="item.url"
              [target]="openInNewTab() ? '_blank' : '_self'"
              rel="noopener"
              class="flex items-center justify-between gap-3 px-4 py-3 hover:bg-bg-hover transition-colors"
            >
              <span class="text-sm text-text-primary truncate">{{ item.title }}</span>
              <svg lucideExternalLink class="w-4 h-4 text-icon-tertiary shrink-0"></svg>
            </a>
          }
        </div>
      </div>

      <div footer class="flex items-center gap-2">
        <app-button variant="ghost" size="md" (click)="digestPreview.set(null)">
          {{ 'COMMON.CLOSE' | translate }}
        </app-button>
        @if (digestPreview(); as d) {
          <app-button
            variant="primary"
            size="md"
            (click)="markRead(d); digestPreview.set(null)"
          >
            {{ 'ARTICLE.MARK_READ' | translate }}
          </app-button>
        }
      </div>
    </app-modal>

    <!-- Cluster Sources Modal -->
    <app-modal
      [open]="clusterModalOpen()"
      [title]="activeCluster()?.topicLabel || ('TIMELINE.CLUSTER_TITLE' | translate)"
      [subtitle]="
        activeCluster()
          ? ('TIMELINE.CLUSTER_SUBTITLE' | translate: { count: activeCluster()!.articleCount })
          : ''
      "
      (close)="clusterModalOpen.set(false)"
    >
      @if (clusterLoading()) {
        <div class="space-y-3 py-2">
          <app-skeleton variant="row"></app-skeleton>
          <app-skeleton variant="row"></app-skeleton>
        </div>
      } @else if (activeCluster(); as cluster) {
        <div class="space-y-3 max-h-96 overflow-y-auto">
          @for (ca of cluster.articles; track ca.id) {
            <a
              [href]="ca.url"
              [target]="openInNewTab() ? '_blank' : '_self'"
              rel="noopener"
              class="block rounded-xl border border-border-default p-3.5 hover:bg-bg-hover transition-colors"
            >
              <div class="flex items-center justify-between gap-2 text-xs text-text-tertiary mb-1">
                <span class="font-medium text-text-secondary flex items-center gap-1.5">
                  <svg lucideLayers class="w-3.5 h-3.5 text-icon-accent"></svg>
                  {{ ca.source?.name || 'Source' }}
                </span>
                <svg lucideExternalLink class="w-3.5 h-3.5"></svg>
              </div>
              <p class="text-sm font-medium text-text-primary">{{ ca.title }}</p>
            </a>
          }
        </div>
      }
      <div footer>
        <app-button variant="ghost" size="md" (click)="clusterModalOpen.set(false)">
          {{ 'COMMON.CLOSE' | translate }}
        </app-button>
      </div>
    </app-modal>

    <!-- Keyboard Shortcuts Modal -->
    <app-modal
      [open]="helpOpen()"
      [title]="'TIMELINE.SHORTCUTS_TITLE' | translate"
      (close)="helpOpen.set(false)"
    >
      <dl class="space-y-3">
        @for (shortcut of shortcuts; track shortcut.key) {
          <div class="flex items-center justify-between gap-4">
            <dt class="text-sm text-text-primary">{{ shortcut.label | translate }}</dt>
            <dd>
              <kbd
                class="inline-flex min-w-6 items-center justify-center px-1.5 py-0.5 rounded-sm bg-bg-muted text-xs font-mono text-text-secondary"
              >{{ shortcut.key }}</kbd>
            </dd>
          </div>
        }
      </dl>
      <div footer>
        <app-button variant="ghost" size="md" (click)="helpOpen.set(false)">
          {{ 'COMMON.CLOSE' | translate }}
        </app-button>
      </div>
    </app-modal>
  `,
})
export class ReaderComponent implements OnInit, OnDestroy {
  private feedsService = inject(FeedsService);
  private intelligenceService = inject(IntelligenceService, { optional: true });
  private watchlistService = inject(WatchlistService, { optional: true });
  private themeService = inject(ThemeService, { optional: true });
  private route = inject(ActivatedRoute, { optional: true });
  private toast = inject(ToastService);
  private translate = inject(TranslateService);
  private injector = inject(Injector);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  articles = signal<ArticleItem[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);
  private requestCounter = 0;
  tags = signal<string[]>([]);
  tagCounts = signal<Record<string, number>>({});
  tagSearch = signal<string>('');
  tagsExpanded = signal<boolean>(false);
  tagFilterOpen = signal<boolean>(false);
  selectedTag = signal<string | null>(null);

  filteredTags = computed(() => {
    const q = this.tagSearch().trim().toLowerCase();
    const list = this.tags();
    if (!q) return list;
    return list.filter((t) => t.toLowerCase().includes(q));
  });
  trendingOnly = signal<boolean>(false);
  trendingTopics = signal<TrendingTopic[]>([]);
  groupSimilar = signal<boolean>(false);
  lastSyncedAt = signal<Date | null>(null);

  density = signal<Density>(this.readDensity());
  view = signal<ViewFilter>('all');

  readIds = signal<Set<string>>(new Set());
  savedIds = signal<Set<string>>(new Set());

  page = signal(1);
  hasMore = signal(true);
  searchQuery = signal('');

  digestPreview = signal<ArticleItem | null>(null);
  digestSearch = signal('');

  clusterModalOpen = signal(false);
  clusterLoading = signal(false);
  activeCluster = signal<StoryClusterResponse | null>(null);

  openInNewTab = computed(() => this.themeService?.openInNewTab?.() ?? true);

  viewOptions = computed<SegmentOption[]>(() => [
    { label: this.t('TIMELINE.VIEW_ALL', 'All'), value: 'all' },
    { label: this.t('TIMELINE.VIEW_UNREAD', 'Unread'), value: 'unread' },
    { label: this.t('TIMELINE.VIEW_SAVED', 'Saved'), value: 'saved' },
    { label: this.t('TIMELINE.VIEW_FOR_YOU', 'For You'), value: 'for_you' },
  ]);

  densityOptions = computed<SegmentOption[]>(() => [
    { ariaLabel: this.t('TIMELINE.DENSITY_COMPACT', 'Compact'), value: 'compact', icon: 'rows-3' },
    {
      ariaLabel: this.t('TIMELINE.DENSITY_COMFORTABLE', 'Comfortable'),
      value: 'comfortable',
      icon: 'layout-list',
    },
    { ariaLabel: this.t('TIMELINE.DENSITY_MAGAZINE', 'Magazine'), value: 'magazine', icon: 'newspaper' },
  ]);

  trendingChipLabel = computed(() => {
    const base = this.t('TIMELINE.TRENDING', 'Trending');
    const top = this.trendingTopics()[0];
    return top ? `${base}: ${top.term}` : base;
  });

  trendingChipCount = computed<string | undefined>(() => {
    const top = this.trendingTopics()[0];
    return top ? `${top.burstMultiplier.toFixed(1)}×` : undefined;
  });

  @ViewChild('tagContainer') tagContainer?: ElementRef;
  private isDragging = false;
  private startX = 0;
  private scrollLeft = 0;

  private searchSubject = new Subject<string>();
  private searchSub?: Subscription;
  private limit = 20;
  private listShrank = false;
  /** Flags changed here that a list response may not reflect yet, by `read:<id>` or `saved:<id>`. */
  private changes = new Map<string, { value: boolean; saving: boolean }>();
  private saves = new Set<Promise<void>>();

  private observer?: IntersectionObserver;
  private _scrollAnchor?: ElementRef;

  @ViewChild('scrollAnchor') set scrollAnchor(el: ElementRef | undefined) {
    if (el) {
      this._scrollAnchor = el;
      this.setupObserver();
    }
  }

  /** The server total can be older than the list, so never report less than what is listed. */
  unreadCount = computed(() => {
    const stats = this.feedsService.stats?.();
    const tag = this.selectedTag();
    const total = tag
      ? stats?.perTagCounts?.find((item) => item.tag === tag)?.unreadCount
      : stats?.unreadCount;
    return Math.max(
      total ?? 0,
      this.articles().filter((a) => !this.readIds().has(a.id)).length,
    );
  });

  /** The server marks by tag and date only, so the button hides when the list is narrower than that. */
  canMarkAllRead = computed(
    () =>
      (this.view() === 'all' || this.view() === 'unread') &&
      !this.searchQuery() &&
      !this.trendingOnly(),
  );

  /** Without listed articles there is no date up to which the user could have seen them. */
  nothingToMark = computed(() => this.unreadCount() === 0 || this.articles().length === 0);

  headerSubtitle = computed(() => {
    const base =
      this.unreadCount() > 0
        ? this.t('TIMELINE.UNREAD_SUBTITLE', `${this.unreadCount()} unread`, {
            count: this.unreadCount(),
          })
        : this.t('TIMELINE.CAUGHT_UP', 'You are all caught up');
    const synced = this.lastSyncedAt();
    if (!synced) return base;
    const diffMin = Math.max(0, Math.floor((Date.now() - synced.getTime()) / 60000));
    const syncText =
      diffMin < 1
        ? this.t('TIMELINE.LAST_SYNC_NOW', 'last sync just now')
        : this.t('TIMELINE.LAST_SYNC_MINS', `last sync ${diffMin}m ago`, { minutes: diffMin });
    return `${base} · ${syncText}`;
  });

  filteredDigestItems = computed(() => {
    const d = this.digestPreview();
    if (!d?.batchItems) return [];
    const q = this.digestSearch().trim().toLowerCase();
    if (!q) return d.batchItems;
    return d.batchItems.filter((item) => item.title.toLowerCase().includes(q));
  });

  private filtered = computed(() => {
    const v = this.view();
    const trendingTerms = new Set(this.trendingTopics().map((t) => t.term.toLowerCase()));
    const onlyTrending = this.trendingOnly();
    const hideClickbait = this.themeService?.hideClickbait?.() ?? false;

    return this.articles().filter((a) => {
      if (v === 'unread' && this.readIds().has(a.id)) return false;
      if (v === 'saved' && !this.savedIds().has(a.id)) return false;
      if (hideClickbait && a.isClickbait) return false;
      if (onlyTrending && trendingTerms.size > 0) {
        const hay = `${a.title || ''} ${a.content || ''} ${(a.autoTags || []).join(' ')}`.toLowerCase();
        const matches = [...trendingTerms].some((term) => hay.includes(term));
        if (!matches) return false;
      }
      return true;
    });
  });

  visibleGroups = computed<ArticleGroup[]>(() => {
    if (this.searchQuery().trim()) {
      const items = this.filtered();
      return items.length ? [{ label: this.t('TIMELINE.SEARCH_RESULTS', 'Search results'), items }] : [];
    }
    const groups: ArticleGroup[] = [];
    let current: ArticleGroup | null = null;
    for (const a of this.filtered()) {
      const label = this.dayLabel(a.publishedAt);
      if (!current || current.label !== label) {
        current = { label, items: [] };
        groups.push(current);
      }
      current.items.push(a);
    }
    return groups;
  });

  emptyTitle = computed(() => {
    if (this.view() === 'saved') return this.t('TIMELINE.EMPTY_SAVED_TITLE', 'Nothing saved yet');
    if (this.view() === 'unread') return this.t('TIMELINE.EMPTY_UNREAD_TITLE', 'Nothing unread');
    if (this.view() === 'for_you') return this.t('TIMELINE.EMPTY_FOR_YOU_TITLE', 'No personalized picks yet');
    return this.t('TIMELINE.EMPTY_ALL_TITLE', 'No articles found');
  });

  emptyDescription = computed(() => {
    if (this.view() === 'saved') {
      return this.t('TIMELINE.EMPTY_SAVED_DESC', 'Tap the bookmark on any article to keep it here.');
    }
    if (this.view() === 'unread') {
      return this.t('TIMELINE.EMPTY_UNREAD_DESC', 'Every article in this view has been read.');
    }
    if (this.view() === 'for_you') {
      return this.t(
        'TIMELINE.EMPTY_FOR_YOU_DESC',
        'Mark articles as Relevant or Clickbait to train your personal ranking model.',
      );
    }
    return this.t('TIMELINE.EMPTY_ALL_DESC', 'Nothing has landed here yet.');
  });

  readonly shortcuts = SHORTCUTS;
  helpOpen = signal(false);

  private visibleArticles = computed(() => this.visibleGroups().flatMap((g) => g.items));

  /** When the selected article leaves the list, the next one still listed takes over, or else the previous one. */
  selectedId = linkedSignal<ArticleItem[], string | null>({
    source: this.visibleArticles,
    computation: (list, previous) => {
      const id = previous?.value ?? null;
      const ids = new Set(list.map((a) => a.id));
      if (!previous || id === null || ids.has(id)) return id;
      const at = previous.source.findIndex((a) => a.id === id);
      const nearest = [...previous.source.slice(at), ...previous.source.slice(0, at).reverse()];
      return nearest.find((a) => ids.has(a.id))?.id ?? null;
    },
  });

  async ngOnInit() {
    const qp = this.route?.snapshot?.queryParams;
    if (qp?.['search']) {
      this.searchQuery.set(qp['search']);
    }
    if (qp?.['trending'] === '1') {
      this.trendingOnly.set(true);
    }
    const qpView = qp?.['view'];
    if (qpView === 'all' || qpView === 'unread' || qpView === 'saved' || qpView === 'for_you') {
      this.view.set(qpView);
    }

    this.searchSub = this.searchSubject
      .pipe(debounceTime(400), distinctUntilChanged())
      .subscribe((query) => {
        this.searchQuery.set(query);
        this.refresh();
      });

    const localRead = this.readLocalIds(READ_KEY);
    const localSaved = this.readLocalIds(SAVED_KEY);
    if (localRead || localSaved) {
      await this.uploadLocalState(localRead ?? [], localSaved ?? []);
    }

    this.loadTags();
    this.loadTrending();
    this.loadArticles(true);
  }

  ngOnDestroy() {
    this.searchSub?.unsubscribe();
    this.observer?.disconnect();
  }

  setupObserver() {
    if (this.observer) this.observer.disconnect();
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && this.hasMore() && !this.loading()) {
          this.loadArticles();
        }
      },
      { rootMargin: '200px' },
    );
    if (this._scrollAnchor) this.observer.observe(this._scrollAnchor.nativeElement);
  }

  onSearch(query: string) {
    this.searchSubject.next(query);
  }

  async refresh(manual = false) {
    if (manual) {
      void this.loadTags();
      await this.toast.promise(this.reloadFromApi(), {
        loading: this.t('TIMELINE.SYNCING', 'Syncing your timeline…'),
        success: (n) =>
          n > 0
            ? this.t('TIMELINE.UPDATED_COUNT', `Timeline updated · ${n} articles`, { count: n })
            : this.t('TIMELINE.UP_TO_DATE', 'Timeline is up to date'),
        error: this.t('TIMELINE.REFRESH_ERROR', 'Could not refresh the timeline'),
      });
      return;
    }
    this.loadArticles(true);
  }

  private async reloadFromApi(): Promise<number> {
    this.page.set(1);
    this.hasMore.set(true);
    this.loading.set(true);
    this.forgetSavedChanges();
    const requestId = ++this.requestCounter;
    try {
      const response = await this.feedsService.getArticles({
        view: this.view(),
        clustered: this.groupSimilar() || undefined,
        tag: this.selectedTag() || undefined,
        search: this.searchQuery() || undefined,
        page: 1,
        limit: this.limit,
      });
      const selected = this.selectedId();
      const data = response.data || [];
      if (requestId !== this.requestCounter) return response.total ?? data.length;
      this.hydrateUserState(data);
      this.articles.set(data);
      if (!this.visibleArticles().some((a) => a.id === selected)) this.selectedId.set(null);
      this.lastSyncedAt.set(new Date());
      this.hasMore.set(response.page < response.totalPages);
      if (this.hasMore()) this.page.set(2);
      return response.total ?? data.length;
    } finally {
      if (requestId === this.requestCounter) this.loading.set(false);
    }
  }

  async loadTags() {
    try {
      const [subs, stats] = await Promise.all([
        this.feedsService.getSubscriptions?.() ?? Promise.resolve([]),
        this.feedsService.getStats?.() ?? Promise.resolve(null),
      ]);
      const visibleSubs = (subs || []).filter((s) => !s.hideFromTimeline);
      const counts: Record<string, number> = {};
      if (stats?.perTagCounts?.length && visibleSubs.length === (subs || []).length) {
        for (const item of stats.perTagCounts) {
          counts[item.tag] = item.count;
        }
      }
      const allTags = new Set(
        visibleSubs.flatMap((s) => (s.tags && s.tags.length > 0 ? s.tags : ['default'])),
      );
      if (stats?.perTagCounts?.length && visibleSubs.length === (subs || []).length) {
        for (const item of stats.perTagCounts) {
          allTags.add(item.tag);
        }
      }
      if (Object.keys(counts).length === 0 && visibleSubs.length > 0) {
        for (const s of visibleSubs) {
          const tlist = s.tags && s.tags.length > 0 ? s.tags : ['default'];
          for (const t of tlist) counts[t] = (counts[t] || 0) + 1;
        }
      }
      this.tagCounts.set(counts);
      this.tags.set(Array.from(allTags).sort());
    } catch {
      /* tags are optional chrome */
    }
  }

  tagCount(tag: string): number | undefined {
    return this.tagCounts()[tag];
  }

  async loadTrending() {
    try {
      if (!this.intelligenceService?.getTrending) return;
      const items = await this.intelligenceService.getTrending();
      this.trendingTopics.set(items || []);
      if (this.trendingOnly()) this.selectedId.set(null);
    } catch {
      /* trending is optional */
    }
  }

  selectAllNews() {
    this.trendingOnly.set(false);
    this.selectTag(null);
  }

  toggleTrending() {
    this.selectedId.set(null);
    this.trendingOnly.update((v) => !v);
    if (this.trendingOnly() && this.selectedTag()) {
      this.selectedTag.set(null);
      this.refresh();
    }
  }

  selectTag(tag: string | null) {
    this.trendingOnly.set(false);
    this.selectedTag.set(tag);
    this.refresh();
  }

  toggleGroupSimilar(checked: boolean) {
    this.groupSimilar.set(checked);
    this.refresh();
  }

  setDensity(d: Density) {
    this.density.set(d);
    try {
      localStorage.setItem(DENSITY_KEY, d);
    } catch {
      /* private mode */
    }
  }

  setView(v: ViewFilter) {
    this.selectedId.set(null);
    const prev = this.view();
    this.view.set(v);
    if (prev !== v) {
      this.loadArticles(true);
    }
  }

  isRead(id: string) {
    return this.readIds().has(id);
  }

  isSaved(id: string) {
    return this.savedIds().has(id);
  }

  markRead(article: ArticleItem) {
    if (this.readIds().has(article.id)) return;
    this.setRead(article.id, true);
  }

  toggleRead(article: ArticleItem) {
    this.setRead(article.id, !this.readIds().has(article.id));
  }

  async markAllRead() {
    if (this.loading() || this.nothingToMark()) return;
    // Taken before waiting: the filters stay clickable, and this cannot be undone.
    const tag = this.selectedTag() || undefined;
    const requestId = this.requestCounter;
    // Not the load time: an article fetched later can have an earlier date, and was never listed.
    const before = Math.max(
      0,
      ...this.articles().map((a) => Date.parse(a.publishedAt ?? '') || 0),
    );
    this.loading.set(true);
    try {
      await this.pendingSaves();
      await this.feedsService.markAllRead({ tag, before: new Date(before).toISOString() });
      this.toast.success(this.t('TIMELINE.MARKED_ALL_READ', 'Articles marked as read'), {
        description: tag,
      });
      await this.loadArticles(true);
    } catch {
      if (requestId === this.requestCounter) {
        this.loading.set(false);
        // Reaching the end of the list while loading was on went unanswered.
        this.setupObserver();
      }
      this.toast.error(this.t('TIMELINE.MARK_ALL_READ_ERROR', 'Could not mark everything as read'), {
        description: tag,
      });
    }
  }

  toggleSaved(article: ArticleItem) {
    const next = !this.savedIds().has(article.id);
    this.setSaved(article.id, next);
    this.toast.info(
      next ? this.t('ARTICLE.SAVED_TOAST', 'Saved') : this.t('ARTICLE.UNSAVED_TOAST', 'Removed from saved'),
      {
        description: article.title,
        action: {
          label: this.t('COMMON.UNDO', 'Undo'),
          run: () => this.setSaved(article.id, !next),
        },
        duration: 3500,
      },
    );
  }

  async onFeedback(event: { article: ArticleItem; feedback: ArticleFeedback }) {
    const { article, feedback } = event;
    const prev = article.feedback ?? null;
    this.articles.update((list) =>
      list.map((a) => (a.id === article.id ? { ...a, feedback } : a)),
    );
    try {
      await this.feedsService.sendFeedback?.(article.id, feedback);
      if (feedback) {
        this.toast.success(
          feedback === 'RELEVANT'
            ? this.t('ARTICLE.FEEDBACK_RELEVANT_SAVED', 'Marked as relevant')
            : this.t('ARTICLE.FEEDBACK_CLICKBAIT_SAVED', 'Marked as clickbait'),
        );
      }
    } catch {
      this.articles.update((list) =>
        list.map((a) => (a.id === article.id ? { ...a, feedback: prev } : a)),
      );
      this.toast.error(this.t('ARTICLE.FEEDBACK_ERROR', 'Could not save feedback'));
    }
  }

  async onWatchDiff(article: ArticleItem) {
    if (!this.watchlistService?.createMonitor) return;
    try {
      await this.watchlistService.createMonitor({
        articleId: article.id,
        title: article.title,
        url: article.url,
      });
      this.toast.success(this.t('ARTICLE.WATCH_ADDED', 'Added to Watchlist'), {
        description: article.title,
      });
    } catch {
      this.toast.error(this.t('ARTICLE.WATCH_ERROR', 'Could not add page to Watchlist'));
    }
  }

  openDigestPreview(article: ArticleItem) {
    this.digestSearch.set('');
    this.digestPreview.set(article);
  }

  async onOpenCluster(clusterId: string) {
    this.clusterModalOpen.set(true);
    this.clusterLoading.set(true);
    this.activeCluster.set(null);
    try {
      const res = await this.intelligenceService?.getCluster?.(clusterId);
      if (res) this.activeCluster.set(res);
    } catch {
      this.toast.error(this.t('TIMELINE.CLUSTER_ERROR', 'Could not load clustered sources'));
    } finally {
      this.clusterLoading.set(false);
    }
  }

  private hydrateUserState(items: ArticleItem[]) {
    const nextRead = new Set(this.readIds());
    const nextSaved = new Set(this.savedIds());
    for (const { id, isRead, isSaved } of items) {
      if (this.changes.get(`read:${id}`)?.value ?? isRead) nextRead.add(id);
      else nextRead.delete(id);
      if (this.changes.get(`saved:${id}`)?.value ?? isSaved) nextSaved.add(id);
      else nextSaved.delete(id);
    }
    this.readIds.set(nextRead);
    this.savedIds.set(nextSaved);
  }

  private setRead(id: string, isRead: boolean) {
    this.trackSave(this.changeFlag('read', id, isRead));
  }

  private setSaved(id: string, isSaved: boolean) {
    this.trackSave(this.changeFlag('saved', id, isSaved));
  }

  private trackSave(save: Promise<void>) {
    this.saves.add(save);
    void save.finally(() => this.saves.delete(save));
  }

  private async pendingSaves() {
    while (this.saves.size > 0) await Promise.all(this.saves);
  }

  /**
   * Sends one request at a time per flag, because two in flight could reach the
   * server in the wrong order. A click made meanwhile sets the value to send next.
   */
  private async changeFlag(flag: 'read' | 'saved', id: string, value: boolean) {
    const sig = flag === 'read' ? this.readIds : this.savedIds;
    let stored = sig().has(id);
    this.mutateSet(sig, id, value);

    const key = `${flag}:${id}`;
    const ongoing = this.changes.get(key);
    if (ongoing?.saving) {
      ongoing.value = value;
      return;
    }

    const change = { value, saving: true };
    this.changes.set(key, change);
    let sent: boolean;
    do {
      sent = change.value;
      try {
        if (flag === 'read') await this.feedsService.markRead(id, sent);
        else await this.feedsService.toggleSaved(id, sent);
        stored = sent;
      } catch {
        /* the flag goes back to what the server has */
      }
    } while (change.value !== sent);

    change.value = stored;
    change.saving = false;
    this.mutateSet(sig, id, stored);
    if (this.filtered().length === 0 && this.hasMore() && !this.loading()) {
      this.loadArticles();
    }
  }

  /** A list requested from now on already includes the changes the server stored. */
  private forgetSavedChanges() {
    for (const [key, change] of this.changes) {
      if (!change.saving) this.changes.delete(key);
    }
  }

  private mutateSet(sig: WritableSignal<Set<string>>, id: string, add: boolean) {
    const next = new Set(sig());
    if (add) next.add(id);
    else next.delete(id);
    sig.set(next);
    this.listShrank = true;
  }

  /**
   * An article that is read (or unsaved) leaves the unread (or saved) view on the
   * server and the ones after it move up, so the next page number would skip some.
   * Go back to the page where the articles still listed here end.
   */
  private nextPage(): number {
    if (!this.listShrank || !this.changesLeaveTheView()) return this.page();
    this.listShrank = false;
    return Math.min(this.page(), Math.floor(this.stillListed() / this.limit) + 1);
  }

  private changesLeaveTheView(): boolean {
    return this.view() === 'unread' || this.view() === 'saved';
  }

  private stillListed(): number {
    const v = this.view();
    if (v === 'unread') return this.articles().filter((a) => !this.readIds().has(a.id)).length;
    if (v === 'saved') return this.articles().filter((a) => this.savedIds().has(a.id)).length;
    return this.articles().length;
  }

  /** Read and saved flags used to live only in localStorage: hand them to the server once. */
  private async uploadLocalState(readIds: string[], savedIds: string[]) {
    try {
      if (readIds.length || savedIds.length) {
        await this.feedsService.importArticleStates(readIds, savedIds);
      }
      localStorage.removeItem(READ_KEY);
      localStorage.removeItem(SAVED_KEY);
    } catch {
      /* the keys stay, so the next load tries again */
    }
  }

  /** null when there is nothing stored; ids the API would reject are dropped. */
  private readLocalIds(key: string): string[] | null {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return null;
      const ids: unknown = JSON.parse(raw);
      if (!Array.isArray(ids)) return [];
      return ids.filter((id) => typeof id === 'string' && UUID.test(id)).slice(-IMPORT_MAX);
    } catch {
      return [];
    }
  }

  private readDensity(): Density {
    try {
      const v = localStorage.getItem(DENSITY_KEY);
      if (v === 'compact' || v === 'comfortable' || v === 'magazine') return v;
    } catch {
      /* ignore */
    }
    return 'comfortable';
  }

  brandColor(article: any): string {
    const seed = article.source?.url || article.source?.name || article.source?.id || 'feed';
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    const hue = Math.abs(hash) % 360;
    return `hsl(${hue} 55% 45%)`;
  }

  private dayLabel(value: string | Date | undefined): string {
    if (!value) return 'Earlier';
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return 'Earlier';
    const today = new Date();
    const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((startOf(today) - startOf(d)) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
    return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  }

  async loadArticles(reset = false) {
    if (reset) {
      this.page.set(1);
      this.articles.set([]);
      this.selectedId.set(null);
      this.hasMore.set(true);
      this.error.set(null);
      this.listShrank = false;
    }
    if (!this.hasMore()) return;

    this.loading.set(true);
    const requestId = ++this.requestCounter;
    if (!reset && this.changesLeaveTheView() && this.saves.size > 0) {
      // The page is computed from the flags shown here, so the server must have them.
      await this.pendingSaves();
      if (requestId !== this.requestCounter) return;
    }
    this.page.set(this.nextPage());
    this.forgetSavedChanges();
    const listedBefore = this.stillListed();
    try {
      const response = await this.feedsService.getArticles({
        view: this.view(),
        clustered: this.groupSimilar() || undefined,
        tag: this.selectedTag() || undefined,
        search: this.searchQuery() || undefined,
        page: this.page(),
        limit: this.limit,
      });
      if (requestId !== this.requestCounter) {
        return;
      }
      // Articles that left the list meanwhile moved the rest up, some of them to
      // before this page: ask again from where the list ends now.
      const listedNow = this.stillListed();
      if (listedNow < listedBefore && (this.page() - 1) * this.limit > listedNow) {
        await this.loadArticles();
        return;
      }
      const loaded = new Set(this.articles().map((a) => a.id));
      const newArticles = (response.data || []).filter((a) => !loaded.has(a.id));
      this.hydrateUserState(newArticles);
      if (reset) {
        this.articles.set(newArticles);
        this.lastSyncedAt.set(new Date());
      } else {
        this.articles.update((prev) => {
          const loaded = new Set(prev.map((a) => a.id));
          return [...prev, ...newArticles.filter((a) => !loaded.has(a.id))];
        });
      }

      this.hasMore.set(response.page < response.totalPages);
      if (this.hasMore()) this.page.update((p) => p + 1);
      // Too few new rows may leave the anchor in view, and the observer only
      // fires again when that changes or when it is set up again.
      if (this.hasMore() && newArticles.length < this.limit) this.setupObserver();
    } catch (err: any) {
      if (requestId !== this.requestCounter) {
        return;
      }
      console.error('Falha ao carregar artigos', err);
      if (reset) {
        this.error.set(err?.message || this.t('COMMON.ERROR_LOADING_ARTICLES_DESC', 'Could not load articles.'));
      } else {
        this.toast.error(this.t('TIMELINE.LOAD_MORE_ERROR', 'Could not load more articles'));
      }
    } finally {
      if (requestId === this.requestCounter) {
        this.loading.set(false);
      }
    }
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
    el.scrollLeft = this.scrollLeft - (x - this.startX) * 1.5;
  }

  @HostListener('window:keydown', ['$event'])
  onShortcut(event: KeyboardEvent) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as Partial<HTMLElement> | null;
    if (target?.closest?.('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('[role="dialog"]')) return;

    const key = event.key.toLowerCase();
    if (!['j', 'k', 'o', 'm', 's', '?'].includes(key)) return;
    event.preventDefault();

    const focusedId = target?.closest?.('[data-article-id]')?.getAttribute('data-article-id');
    if (focusedId && !this.revealing) this.selectedId.set(focusedId);

    if (key === 'j' || key === 'k') this.moveSelection(key === 'j' ? 1 : -1, event.repeat);
    else if (!event.repeat) this.runShortcut(key);
  }

  /** The article on which j last asked for a page, until j or k moves again. */
  private pagedFrom: string | null = null;

  private moveSelection(step: 1 | -1, held: boolean) {
    const list = this.visibleArticles();
    const next = list[list.findIndex((a) => a.id === this.selectedId()) + step];
    if (next) {
      this.pagedFrom = null;
      this.selectedId.set(next.id);
      this.revealSelection();
    } else if (step === 1 && this.hasMore() && !this.loading()) {
      // No move since the last request: that page failed or added nothing to the list.
      if (held && this.pagedFrom === this.selectedId()) return;
      this.pagedFrom = this.selectedId();
      this.loadArticles();
    }
  }

  private runShortcut(key: string) {
    if (key === '?') {
      this.helpOpen.set(true);
      return;
    }
    const article = this.visibleArticles().find((a) => a.id === this.selectedId());
    if (!article) return;
    if (key === 'o' && article.kind === 'DIGEST') {
      this.openDigestPreview(article);
      return;
    }
    if (key === 'o') this.selectedCard()?.querySelector('a')?.click();
    if (key === 'm') this.toggleRead(article);
    if (key === 's' && article.kind !== 'NOTICE') this.toggleSaved(article);
    this.revealSelection();
  }

  /** Until the next render the focus is still on the previous card. */
  private revealing = false;

  /** Real focus, so that screen readers announce the card and Tab continues from it. */
  private revealSelection() {
    this.revealing = true;
    afterNextRender(
      () => {
        this.revealing = false;
        const card = this.selectedCard();
        if (!card) return;
        if (!card.contains(document.activeElement)) card.focus({ preventScroll: true });
        card.scrollIntoView({ block: 'nearest' });
      },
      { injector: this.injector },
    );
  }

  private selectedCard() {
    return this.host.nativeElement.querySelector<HTMLElement>(`[data-article-id="${this.selectedId()}"]`);
  }

  private t(key: string, fallback: string, params?: Record<string, unknown>): string {
    const res = this.translate.instant(key, params);
    return !res || res === key ? fallback : res;
  }
}
