import { Component, computed, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { LucidePencil, LucidePlus, LucideRefreshCw } from '@lucide/angular';
import {
  ArticleFeedback,
  CustomFeed,
  FeedsService,
  FeedSubscription,
} from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';
import { ThemeService } from '../core/theme.service';
import { BadgeComponent, BadgeTone } from '../ui/atoms/badge.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { ChipComponent } from '../ui/atoms/chip.component';
import { FeedIconComponent } from '../ui/atoms/feed-icon.component';
import { SearchFieldComponent } from '../ui/atoms/search-field.component';
import { SegmentedComponent, SegmentOption } from '../ui/atoms/segmented.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { ArticleCardComponent, ArticleDensity } from '../ui/molecules/article-card.component';
import { DigestBatchCardComponent } from '../ui/molecules/digest-batch-card.component';
import { EmptyStateComponent } from '../ui/molecules/empty-state.component';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { SkeletonComponent } from '../ui/molecules/skeleton.component';
import { UpdateNoticeCardComponent } from '../ui/molecules/update-notice-card.component';
import { DigestDrawerComponent } from './digest-drawer.component';
import { FeedBuilderModalComponent } from './feed-builder-modal.component';

type ViewFilter = 'all' | 'unread' | 'saved';

@Component({
  selector: 'app-custom-feed',
  standalone: true,
  imports: [
    LucidePencil,
    LucidePlus,
    LucideRefreshCw,
    BadgeComponent,
    ButtonComponent,
    ChipComponent,
    FeedIconComponent,
    SearchFieldComponent,
    SegmentedComponent,
    AlertComponent,
    ArticleCardComponent,
    DigestBatchCardComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    SkeletonComponent,
    UpdateNoticeCardComponent,
    DigestDrawerComponent,
    FeedBuilderModalComponent,
  ],
  template: `
    <div class="max-w-[768px] mx-auto">
      <app-page-header [title]="feed()?.name || 'Custom feed'" [subtitle]="headerSubtitle()">
        <div actions class="flex flex-wrap items-center gap-2">
          @if (feed(); as f) {
            <span
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-bg-muted border border-border-subtle text-xs font-medium text-text-secondary"
              [title]="f.icon || 'layers'"
            >
              <app-feed-icon
                [name]="f.icon"
                sizeClass="w-3.5 h-3.5"
                [style.color]="f.color || null"
              ></app-feed-icon>
              <span>{{ f.name }}</span>
            </span>
            <app-badge
              [tone]="notificationBadgeTone()"
              [dot]="f.notifyEnabled"
              [label]="notificationLabel()"
            ></app-badge>
            <app-button variant="secondary" size="md" (click)="openEditFeed()">
              <svg lucidePencil class="w-4 h-4"></svg>
              <span>Edit feed</span>
            </app-button>
            <app-button
              variant="secondary"
              size="md"
              [disabled]="loading()"
              (click)="loadArticles()"
            >
              <svg lucideRefreshCw class="w-4 h-4" [class.animate-spin-sync]="loading()"></svg>
              <span>Refresh</span>
            </app-button>
          } @else {
            <app-button variant="primary" size="md" (click)="openNewFeed()">
              <svg lucidePlus class="w-4 h-4"></svg>
              <span>New feed</span>
            </app-button>
          }
        </div>
      </app-page-header>

      @if (feed()) {
        <!-- Search & View/Density Controls -->
        <div class="flex flex-col gap-4 mb-5">
          <app-search-field
            [value]="searchQuery()"
            (valueChange)="onSearch($event)"
            placeholder="Search inside this custom feed..."
          ></app-search-field>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <app-segmented
              [options]="viewOptions"
              [value]="view()"
              (valueChange)="setView($event)"
              ariaLabel="View filter"
            ></app-segmented>

            <app-segmented
              [options]="densityOptions"
              [value]="density()"
              (valueChange)="density.set($event)"
              ariaLabel="Reading density"
            ></app-segmented>
          </div>
        </div>

        <!-- Source Filter Chips -->
        @if (sourceChips().length > 0) {
          <div class="flex flex-col gap-2 mb-6">
            <div class="w-full sm:w-64">
              <app-search-field
                [(value)]="sourceFilter"
                placeholder="Filter sources in this feed..."
              ></app-search-field>
            </div>
            <div class="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide">
              <app-chip
                label="All sources"
                [selected]="selectedSourceId() === null"
                (click)="selectSource(null)"
              ></app-chip>
              @for (src of filteredSourceChips(); track src.id) {
                <app-chip
                  [label]="src.name"
                  [selected]="selectedSourceId() === src.id"
                  (click)="selectSource(src.id)"
                ></app-chip>
              }
            </div>
          </div>
        }
      }

      <!-- Timeline Content -->
      @if (loading() && articles().length === 0) {
        <div class="space-y-4">
          <app-skeleton variant="article"></app-skeleton>
          <app-skeleton variant="article"></app-skeleton>
          <app-skeleton variant="article"></app-skeleton>
        </div>
      } @else if (error()) {
        <app-alert tone="danger" title="Could not load custom feed" [description]="error()!">
          <div class="mt-3">
            <app-button variant="secondary" size="sm" (click)="loadFeedAndArticles()"
              >Retry</app-button
            >
          </div>
        </app-alert>
      } @else if (!feed() && !isNewRoute()) {
        <app-empty-state
          title="Custom feed not found"
          description="This custom feed may have been deleted or does not exist."
        >
          <div action>
            <app-button variant="primary" size="md" (click)="openNewFeed()">
              Create custom feed
            </app-button>
          </div>
        </app-empty-state>
      } @else if (articles().length === 0 && !isNewRoute()) {
        <app-empty-state
          title="No matching articles yet"
          description="Adjust the selected sources, tags, or filters to see items here."
        >
          <div action>
            <app-button variant="secondary" size="md" (click)="openEditFeed()">
              Edit feed rules
            </app-button>
          </div>
        </app-empty-state>
      } @else if (!isNewRoute()) {
        <div
          [class]="
            density() === 'compact'
              ? 'rounded-2xl border border-border-default overflow-hidden bg-bg-surface divide-y divide-border-subtle shadow-elevation-1'
              : 'flex flex-col gap-4'
          "
        >
          @for (article of articles(); track article.id) {
            @if (article.kind === 'NOTICE') {
              <app-update-notice-card
                [article]="article"
                [isRead]="!!article.isRead"
                [brandColor]="brandColor(article)"
                [openInNewTab]="openInNewTab()"
                (openSource)="markArticleRead(article, true)"
                (markRead)="toggleArticleRead(article)"
              ></app-update-notice-card>
            } @else if (article.kind === 'DIGEST') {
              <app-digest-batch-card
                [article]="article"
                [isRead]="!!article.isRead"
                [isSaved]="!!article.isSaved"
                [brandColor]="brandColor(article)"
                [openInNewTab]="openInNewTab()"
                (viewAll)="openDigestDrawer($event)"
                (markRead)="toggleArticleRead(article)"
                (toggleSave)="toggleArticleSaved(article)"
              ></app-digest-batch-card>
            } @else {
              <app-article-card
                [article]="article"
                [density]="density()"
                [isRead]="!!article.isRead"
                [isSaved]="!!article.isSaved"
                [brandColor]="brandColor(article)"
                [feedback]="article.feedback ?? null"
                [openInNewTab]="openInNewTab()"
                (markRead)="toggleArticleRead(article)"
                (toggleSave)="toggleArticleSaved(article)"
                (openLink)="markArticleRead(article, true)"
                (feedbackChange)="onFeedbackChange($event)"
                (watchDiff)="onWatchDiff(article)"
              ></app-article-card>
            }
          }
        </div>
      }
    </div>

    <!-- Feed Builder Modal -->
    <app-feed-builder-modal
      [open]="builderOpen()"
      [feed]="editingFeed()"
      [subscriptions]="subscriptions()"
      [availableTags]="availableTags()"
      (close)="onBuilderClose()"
      (saved)="onFeedSaved($event)"
      (deleted)="onFeedDeleted($event)"
    ></app-feed-builder-modal>

    <!-- Batch Digest Slide-over Drawer -->
    <app-digest-drawer
      [open]="drawerArticle() !== null"
      [article]="drawerArticle()"
      [marking]="markingDigest()"
      (close)="drawerArticle.set(null)"
      (markAllRead)="onMarkDigestAllRead($event)"
    ></app-digest-drawer>
  `,
})
export class CustomFeedComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private feedsService = inject(FeedsService);
  private toast = inject(ToastService);
  private theme = inject(ThemeService);

  private routeSub?: Subscription;

  feedId = signal<string>('');
  feed = signal<CustomFeed | null>(null);
  subscriptions = signal<FeedSubscription[]>([]);
  articles = signal<any[]>([]);

  loading = signal(true);
  error = signal<string | null>(null);

  searchQuery = signal('');
  sourceFilter = signal('');
  view = signal<ViewFilter>('all');
  density = signal<ArticleDensity>('comfortable');
  selectedSourceId = signal<string | null>(null);

  builderOpen = signal(false);
  editingFeed = signal<CustomFeed | null>(null);
  drawerArticle = signal<any | null>(null);
  markingDigest = signal(false);

  readonly viewOptions: SegmentOption[] = [
    { label: 'All', value: 'all' },
    { label: 'Unread', value: 'unread' },
    { label: 'Saved', value: 'saved' },
  ];

  readonly densityOptions: SegmentOption[] = [
    { label: 'Compact', value: 'compact' },
    { label: 'Comfortable', value: 'comfortable' },
    { label: 'Magazine', value: 'magazine' },
  ];

  isNewRoute = computed(() => this.feedId() === 'new');

  openInNewTab = computed(() => {
    const fn = (this.theme as any).openInNewTab;
    return typeof fn === 'function' ? Boolean(fn()) : true;
  });

  availableTags = computed(() => {
    const tags = new Set<string>();
    for (const sub of this.subscriptions()) {
      for (const t of sub.tags || []) tags.add(t);
    }
    return Array.from(tags).sort();
  });

  sourceChips = computed(() => {
    const f = this.feed();
    const map = new Map<string, string>();
    const allowedSubIds = new Set(f?.subscriptionIds || []);
    const allowedTags = new Set(
      (f?.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    );

    if (f && (allowedSubIds.size > 0 || allowedTags.size > 0)) {
      for (const sub of this.subscriptions()) {
        if (!sub.source?.id) continue;
        const subTags = new Set((sub.tags || []).map((t) => t.trim().toLowerCase()));
        let matches = false;
        if (f.matchMode === 'ALL') {
          const subMatch = allowedSubIds.size === 0 || (Boolean(sub.id) && allowedSubIds.has(sub.id!));
          const tagsMatch =
            allowedTags.size === 0 || [...allowedTags].every((tag) => subTags.has(tag));
          matches = subMatch && tagsMatch;
        } else {
          const subMatch = allowedSubIds.size > 0 && Boolean(sub.id) && allowedSubIds.has(sub.id!);
          const tagsMatch =
            allowedTags.size > 0 && [...allowedTags].some((tag) => subTags.has(tag));
          matches = subMatch || tagsMatch;
        }
        if (matches) {
          map.set(sub.source.id, sub.customName || sub.source.name || sub.source.url);
        }
      }
    }

    for (const art of this.articles()) {
      if (art.source?.id && !map.has(art.source.id)) {
        map.set(art.source.id, art.source.name || 'Source');
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  });

  filteredSourceChips = computed(() => {
    const q = this.sourceFilter().trim().toLowerCase();
    const list = this.sourceChips();
    if (!q) return list;
    return list.filter((s) => s.name.toLowerCase().includes(q));
  });

  headerSubtitle = computed(() => {
    const f = this.feed();
    if (!f) return 'Create a custom feed combining your sources and tags.';
    const srcCount = f.subscriptionIds?.length || 0;
    const tagCount = f.tags?.length || 0;
    const mode = f.matchMode === 'ALL' ? 'Match all rules' : 'Match any rule';
    return `${srcCount} sources · ${tagCount} tags · ${mode}`;
  });

  notificationBadgeTone = computed<BadgeTone>(() => {
    const f = this.feed();
    if (!f || !f.notifyEnabled) return 'neutral';
    return f.notifyMode === 'ALERTS_ONLY' ? 'info' : 'accent';
  });

  notificationLabel = computed(() => {
    const f = this.feed();
    if (!f || !f.notifyEnabled) return 'Notifications off';
    switch (f.notifyMode) {
      case 'DAILY_DIGEST':
        return 'Notify: Daily Digest';
      case 'ALERTS_ONLY':
        return 'Notify: Alerts only';
      default:
        return 'Notify: Instant';
    }
  });

  ngOnInit() {
    this.routeSub = this.route.paramMap.subscribe((params) => {
      const id = params.get('id') || '';
      this.feedId.set(id);
      this.selectedSourceId.set(null);
      this.searchQuery.set('');
      this.loadFeedAndArticles();
    });
  }

  ngOnDestroy() {
    this.routeSub?.unsubscribe();
  }

  async loadFeedAndArticles() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [subs, customFeeds] = await Promise.all([
        this.feedsService.getSubscriptions().catch(() => [] as FeedSubscription[]),
        this.feedsService.getCustomFeeds(),
      ]);
      this.subscriptions.set(subs || []);

      if (this.isNewRoute()) {
        this.feed.set(null);
        this.articles.set([]);
        this.editingFeed.set(null);
        this.builderOpen.set(true);
        this.loading.set(false);
        return;
      }

      const found = (customFeeds || []).find((f) => f.id === this.feedId()) || null;
      this.feed.set(found);
      if (found) {
        this.density.set(found.defaultDensity || 'comfortable');
        await this.loadArticles();
      } else {
        this.articles.set([]);
      }
    } catch (err: any) {
      this.error.set(err?.error?.message || err?.message || 'Failed to load custom feed');
    } finally {
      this.loading.set(false);
    }
  }

  async loadArticles() {
    const id = this.feedId();
    if (!id || id === 'new') return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.feedsService.getCustomFeedArticles(id, {
        view: this.view(),
        sourceId: this.selectedSourceId() || undefined,
        search: this.searchQuery().trim() || undefined,
        page: 1,
        limit: 50,
      });
      this.articles.set(res.data || []);
    } catch (err: any) {
      this.error.set(err?.error?.message || err?.message || 'Failed to load articles');
    } finally {
      this.loading.set(false);
    }
  }

  setView(next: ViewFilter) {
    this.view.set(next);
    this.loadArticles();
  }

  selectSource(sourceId: string | null) {
    this.selectedSourceId.set(sourceId);
    this.loadArticles();
  }

  onSearch(query: string) {
    this.searchQuery.set(query);
    this.loadArticles();
  }

  openNewFeed() {
    this.editingFeed.set(null);
    this.builderOpen.set(true);
  }

  openEditFeed() {
    this.editingFeed.set(this.feed());
    this.builderOpen.set(true);
  }

  onBuilderClose() {
    this.builderOpen.set(false);
    if (this.isNewRoute()) {
      this.router.navigate(['/']);
    }
  }

  onFeedSaved(savedFeed: CustomFeed) {
    this.builderOpen.set(false);
    this.feed.set(savedFeed);
    if (savedFeed.id !== this.feedId()) {
      this.router.navigate(['/feeds', savedFeed.id]);
    } else {
      this.loadFeedAndArticles();
    }
  }

  onFeedDeleted(_id: string) {
    this.builderOpen.set(false);
    this.router.navigate(['/']);
  }

  openDigestDrawer(article: any) {
    this.drawerArticle.set(article);
  }

  async onMarkDigestAllRead(article: any) {
    this.markingDigest.set(true);
    try {
      await this.markArticleRead(article, true);
      this.toast.success('Digest marked as read');
      this.drawerArticle.set(null);
    } finally {
      this.markingDigest.set(false);
    }
  }

  async onOpenNoticeSource(article: any) {
    await this.markArticleRead(article, true);
  }

  async toggleArticleRead(article: any) {
    await this.markArticleRead(article, !article.isRead);
  }

  async markArticleRead(article: any, isRead: boolean) {
    const prev = Boolean(article.isRead);
    this.patchLocalArticle(article.id, { isRead });
    try {
      await this.feedsService.markRead(article.id, isRead);
    } catch {
      this.patchLocalArticle(article.id, { isRead: prev });
      this.toast.error('Could not update read state');
    }
  }

  async toggleArticleSaved(article: any) {
    const next = !article.isSaved;
    this.patchLocalArticle(article.id, { isSaved: next });
    try {
      await this.feedsService.toggleSaved(article.id, next);
    } catch {
      this.patchLocalArticle(article.id, { isSaved: !next });
      this.toast.error('Could not update saved state');
    }
  }

  async onFeedbackChange(event: { article: any; feedback: ArticleFeedback }) {
    const { article, feedback } = event;
    const prev = article.feedback ?? null;
    this.patchLocalArticle(article.id, { feedback });
    try {
      await this.feedsService.sendFeedback(article.id, feedback);
    } catch {
      this.patchLocalArticle(article.id, { feedback: prev });
      this.toast.error('Could not save feedback');
    }
  }

  onWatchDiff(article: any) {
    this.router.navigate(['/watchlist'], {
      queryParams: {
        url: article.url,
        title: article.title,
        articleId: article.id,
      },
    });
  }

  private patchLocalArticle(id: string, patch: Record<string, any>) {
    this.articles.update((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  brandColor(article: any): string {
    const seed = article.source?.url || article.source?.name || article.source?.id || 'feed';
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    return `hsl(${Math.abs(hash) % 360} 55% 45%)`;
  }
}
