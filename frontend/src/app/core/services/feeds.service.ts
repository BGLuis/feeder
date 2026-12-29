import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { API_BASE_URL } from '../api.token';

export type SourceType = 'RSS' | 'SCRAPE' | 'API';
export type DeliveryMode = 'INDIVIDUAL' | 'DIGEST' | 'NOTICE';
export type CustomFeedDeliveryOverride = 'INHERIT' | DeliveryMode;
export type CustomFeedMatchMode = 'ANY' | 'ALL';
export type CustomFeedNotifyMode = 'INSTANT' | 'DAILY_DIGEST' | 'ALERTS_ONLY';
export type ArticleKind = 'ARTICLE' | 'DIGEST' | 'NOTICE';
export type ArticleFeedback = 'RELEVANT' | 'CLICKBAIT' | null;
export type ArticlesView = 'all' | 'unread' | 'saved' | 'for_you';
export type NotificationKind = 'FEED' | 'RULE' | 'PAGE_DIFF' | 'TRENDING' | 'DIGEST' | 'NOTICE';

export interface ApiConfig {
  method?: 'GET' | 'POST';
  headers?: Record<string, string> | string;
  body?: unknown;
  itemsPath?: string;
  idPath?: string;
  titlePath?: string;
  urlPath?: string;
  urlTemplate?: string;
  contentPath?: string;
  imagePath?: string;
  datePath?: string;
}

export interface FeedSubscriptionPayload {
  url: string;
  name?: string;
  tags?: string[];
  isPrivate?: boolean;
  hideFromTimeline?: boolean;
  filterHasImage?: boolean;
  filterKeywords?: string[];
  type?: SourceType;
  deliveryMode?: DeliveryMode;
  apiConfig?: ApiConfig;
  selectors?: Record<string, unknown> | null;
  authStorageState?: string;
}

export interface FeedSubscription {
  id?: string;
  customName?: string;
  tags?: string[];
  isPaused?: boolean;
  hideFromTimeline?: boolean;
  filterHasImage?: boolean;
  filterKeywords?: string[] | null;
  source?: {
    id: string;
    url: string;
    name: string;
    selectors?: Record<string, unknown> | null;
    type?: SourceType | string;
    deliveryMode?: DeliveryMode;
    isPrivate?: boolean;
    hasHiddenConfig?: boolean;
    lastFetchAt?: string | null;
    nextFetchAt?: string | null;
    consecutiveMisses?: number;
    lastError?: string | null;
    lastErrorAt?: string | null;
  };
}

export interface BatchItem {
  title: string;
  url: string;
  meta?: Record<string, unknown>;
}

export interface ArticleEntity {
  text: string;
  label: 'PER' | 'ORG' | 'LOC';
}

export interface ArticleItem {
  id: string;
  title: string;
  url: string;
  link?: string;
  content?: string | null;
  imageUrl?: string | null;
  publishedAt?: string;
  author?: string | null;
  kind?: ArticleKind;
  batchItems?: BatchItem[] | null;
  extractiveSummary?: string[] | null;
  autoTags?: string[] | null;
  entities?: ArticleEntity[] | null;
  simhash?: string | null;
  clusterId?: string | null;
  clusterCount?: number;
  relevanceScore?: number;
  isClickbait?: boolean;
  isRead?: boolean;
  isSaved?: boolean;
  feedback?: ArticleFeedback;
  source?: {
    id: string;
    name: string;
    url?: string;
    type?: SourceType | string;
    deliveryMode?: DeliveryMode;
  };
}

export interface ArticlesQuery {
  view?: ArticlesView;
  customFeedId?: string;
  clustered?: boolean;
  tag?: string;
  search?: string;
  sourceId?: string;
  page?: number;
  limit?: number;
}

export interface ArticlesResponse {
  data: ArticleItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ArticleStateResponse {
  articleId: string;
  isRead: boolean;
  isSaved: boolean;
  feedback: ArticleFeedback;
  updatedAt?: string;
}

export interface FeedStats {
  unreadCount: number;
  savedCount: number;
  sourcesCount: number;
  tagsCount: number;
  perTagCounts: Array<{ tag: string; count: number; unreadCount: number }>;
}

export interface TestSourcePayload {
  url: string;
  type?: SourceType;
  selectors?: Record<string, unknown> | null;
  apiConfig?: ApiConfig | null;
  authStorageState?: string;
}

export interface TestSourceResponse {
  ok: boolean;
  status: number;
  latencyMs: number;
  feedTitle?: string;
  items: Array<{
    title: string;
    url: string;
    content?: string;
    imageUrl?: string;
    publishedAt?: string;
    author?: string;
  }>;
  error?: string;
}

export interface DiscoveredFeed {
  url: string;
  title?: string;
  type?: string;
}

export interface CustomFeed {
  id: string;
  name: string;
  icon?: string | null;
  color?: string | null;
  subscriptionIds?: string[] | null;
  tags?: string[] | null;
  matchMode: CustomFeedMatchMode;
  deliveryOverride: CustomFeedDeliveryOverride;
  notifyEnabled: boolean;
  notifyMode: CustomFeedNotifyMode;
  defaultDensity: 'compact' | 'comfortable' | 'magazine';
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateCustomFeedPayload {
  name: string;
  icon?: string | null;
  color?: string | null;
  subscriptionIds?: string[] | null;
  tags?: string[] | null;
  matchMode?: CustomFeedMatchMode;
  deliveryOverride?: CustomFeedDeliveryOverride;
  notifyEnabled?: boolean;
  notifyMode?: CustomFeedNotifyMode;
  defaultDensity?: 'compact' | 'comfortable' | 'magazine';
}

export type UpdateCustomFeedPayload = Partial<CreateCustomFeedPayload>;

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body?: string | null;
  url?: string | null;
  sourceName?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationsResponse {
  data: AppNotification[];
  unreadCount: number;
  total: number;
}

export interface OpmlImportResult {
  imported: number;
  alreadySubscribed: number;
  remaining: number;
  rejected: Array<{ url: string; reason: string }>;
}

// Subscribing waits for the discovery, so it must end even if the API hangs.
const DISCOVER_TIMEOUT_MS = 15_000;

@Injectable({ providedIn: 'root' })
export class FeedsService {
  private http = inject(HttpClient);
  private apiBaseUrl = inject(API_BASE_URL);
  private apiUrl = `${this.apiBaseUrl}/feeds`;

  stats = signal<FeedStats | null>(null);
  customFeeds = signal<CustomFeed[]>([]);
  unreadNotificationsCount = signal<number>(0);
  private statsTimer?: ReturnType<typeof setTimeout>;

  getSubscriptions(): Promise<FeedSubscription[]> {
    return firstValueFrom(this.http.get<FeedSubscription[]>(this.apiUrl));
  }

  getStats(): Promise<FeedStats> {
    return firstValueFrom(this.http.get<FeedStats>(`${this.apiUrl}/stats`)).then((stats) => {
      this.stats.set(stats);
      return stats;
    });
  }

  getArticles(query: ArticlesQuery): Promise<ArticlesResponse>;
  getArticles(tag?: string, search?: string, page?: number, limit?: number): Promise<ArticlesResponse>;
  getArticles(
    tagOrQuery?: string | ArticlesQuery,
    search?: string,
    page: number = 1,
    limit: number = 50,
  ): Promise<ArticlesResponse> {
    const query: ArticlesQuery =
      typeof tagOrQuery === 'object' && tagOrQuery !== null
        ? tagOrQuery
        : { tag: tagOrQuery, search, page, limit };

    const params = this.buildArticlesParams(query);
    return firstValueFrom(
      this.http.get<ArticlesResponse>(`${this.apiUrl}/articles?${params.toString()}`),
    );
  }

  subscribe(payload: FeedSubscriptionPayload): Promise<FeedSubscription> {
    return firstValueFrom(
      this.http.post<FeedSubscription>(`${this.apiUrl}/subscribe`, payload),
    );
  }

  updateSubscription(
    id: string,
    data: {
      customName?: string;
      tags?: string[];
      url?: string;
      selectors?: Record<string, unknown> | null;
      isPaused?: boolean;
      hideFromTimeline?: boolean;
      filterHasImage?: boolean;
      filterKeywords?: string[];
      deliveryMode?: DeliveryMode;
      apiConfig?: ApiConfig | null;
    },
  ): Promise<FeedSubscription> {
    return firstValueFrom(
      this.http.patch<FeedSubscription>(`${this.apiUrl}/${id}`, data),
    );
  }

  refreshSubscription(id: string): Promise<{ success: boolean }> {
    return firstValueFrom(
      this.http.post<{ success: boolean }>(`${this.apiUrl}/${id}/refresh`, {}),
    );
  }

  deleteSubscription(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`${this.apiUrl}/${id}`));
  }

  markRead(id: string, isRead: boolean): Promise<ArticleStateResponse> {
    return firstValueFrom(
      this.http.post<ArticleStateResponse>(
        `${this.apiUrl}/articles/${id}/read`,
        { isRead },
        // Opening an article in the same tab unloads the page that sends this.
        { keepalive: true },
      ),
    ).then((res) => {
      this.refreshStatsSoon();
      return res;
    });
  }

  toggleSaved(id: string, isSaved: boolean): Promise<ArticleStateResponse> {
    return firstValueFrom(
      this.http.post<ArticleStateResponse>(`${this.apiUrl}/articles/${id}/save`, { isSaved }),
    ).then((res) => {
      this.refreshStatsSoon();
      return res;
    });
  }

  markAllRead(query: { tag?: string; sourceId?: string; before: string }): Promise<{ success: boolean }> {
    return firstValueFrom(
      this.http.post<{ success: boolean }>(`${this.apiUrl}/articles/mark-read`, query),
    ).then((res) => {
      this.refreshStatsSoon();
      return res;
    });
  }

  importArticleStates(readIds: string[], savedIds: string[]): Promise<{ success: boolean }> {
    return firstValueFrom(
      this.http.post<{ success: boolean }>(`${this.apiUrl}/articles/state/import`, {
        readIds,
        savedIds,
      }),
    );
  }

  sendFeedback(id: string, feedback: ArticleFeedback): Promise<ArticleStateResponse> {
    return firstValueFrom(
      this.http.post<ArticleStateResponse>(`${this.apiUrl}/articles/${id}/feedback`, { feedback }),
    );
  }

  testSource(payload: TestSourcePayload): Promise<TestSourceResponse> {
    return firstValueFrom(
      this.http.post<TestSourceResponse>(`${this.apiUrl}/test-source`, payload),
    );
  }

  discoverFeeds(url: string): Promise<DiscoveredFeed[]> {
    return firstValueFrom(
      this.http
        .post<DiscoveredFeed[]>(`${this.apiUrl}/discover`, { url })
        .pipe(timeout(DISCOVER_TIMEOUT_MS)),
    );
  }

  getCustomFeeds(): Promise<CustomFeed[]> {
    return firstValueFrom(this.http.get<CustomFeed[]>(`${this.apiUrl}/custom`)).then((feeds) => {
      this.customFeeds.set(feeds || []);
      return feeds || [];
    });
  }

  createCustomFeed(payload: CreateCustomFeedPayload): Promise<CustomFeed> {
    return firstValueFrom(this.http.post<CustomFeed>(`${this.apiUrl}/custom`, payload)).then(
      (created) => {
        this.customFeeds.update((list) => [...list, created]);
        return created;
      },
    );
  }

  updateCustomFeed(id: string, payload: UpdateCustomFeedPayload): Promise<CustomFeed> {
    return firstValueFrom(
      this.http.patch<CustomFeed>(`${this.apiUrl}/custom/${id}`, payload),
    ).then((updated) => {
      this.customFeeds.update((list) => list.map((item) => (item.id === id ? updated : item)));
      return updated;
    });
  }

  deleteCustomFeed(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.apiUrl}/custom/${id}`)).then(() => {
      this.customFeeds.update((list) => list.filter((item) => item.id !== id));
    });
  }

  getCustomFeedArticles(id: string, query: ArticlesQuery = {}): Promise<ArticlesResponse> {
    const params = this.buildArticlesParams(query);
    return firstValueFrom(
      this.http.get<ArticlesResponse>(`${this.apiUrl}/custom/${id}/articles?${params.toString()}`),
    );
  }

  getNotifications(query: { unreadOnly?: boolean; limit?: number } = {}): Promise<NotificationsResponse> {
    const params = new URLSearchParams();
    if (query.unreadOnly !== undefined) params.set('unreadOnly', String(query.unreadOnly));
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    const qs = params.toString();
    const url = qs ? `${this.apiUrl}/notifications?${qs}` : `${this.apiUrl}/notifications`;
    return firstValueFrom(this.http.get<NotificationsResponse>(url)).then((res) => {
      this.unreadNotificationsCount.set(res?.unreadCount ?? 0);
      return res;
    });
  }

  markNotificationRead(id: string): Promise<{ success: boolean; id: string }> {
    return firstValueFrom(
      this.http.post<{ success: boolean; id: string }>(`${this.apiUrl}/notifications/${id}/read`, {}),
    ).then((res) => {
      this.unreadNotificationsCount.update((c) => Math.max(0, c - 1));
      return res;
    });
  }

  markAllNotificationsRead(): Promise<{ success: boolean; affected: number }> {
    return firstValueFrom(
      this.http.post<{ success: boolean; affected: number }>(
        `${this.apiUrl}/notifications/read-all`,
        {},
      ),
    ).then((res) => {
      this.unreadNotificationsCount.set(0);
      return res;
    });
  }

  exportOpml(): Promise<{ file: Blob; omitted: number }> {
    return firstValueFrom(
      this.http.get(`${this.apiUrl}/opml`, { responseType: 'blob', observe: 'response' }),
    ).then((res) => ({
      file: res.body!,
      omitted: Number(res.headers.get('X-Feeds-Omitted') ?? 0),
    }));
  }

  importOpml(file: File): Promise<OpmlImportResult> {
    const form = new FormData();
    form.append('file', file);
    return firstValueFrom(this.http.post<OpmlImportResult>(`${this.apiUrl}/opml`, form));
  }

  /** One request for a burst of changes: the API allows 120 requests a minute. */
  private refreshStatsSoon() {
    clearTimeout(this.statsTimer);
    this.statsTimer = setTimeout(() => {
      this.getStats().catch(() => undefined);
    }, 500);
  }

  private buildArticlesParams(query: ArticlesQuery): URLSearchParams {
    const params = new URLSearchParams();
    if (query.view) params.set('view', query.view);
    if (query.customFeedId) params.set('customFeedId', query.customFeedId);
    if (query.clustered !== undefined) params.set('clustered', String(query.clustered));
    if (query.tag) params.set('tag', query.tag);
    if (query.search) params.set('search', query.search);
    if (query.sourceId) params.set('sourceId', query.sourceId);
    params.set('page', String(query.page ?? 1));
    params.set('limit', String(query.limit ?? 50));
    return params;
  }
}
