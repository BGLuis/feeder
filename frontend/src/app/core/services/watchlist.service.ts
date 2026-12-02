import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../api.token';

export type MonitorMode = 'TEXT' | 'NUMBER';

export interface PageMonitor {
  id: string;
  articleId?: string | null;
  title: string;
  url: string;
  cssSelector: string;
  mode: MonitorMode;
  useBrowser: boolean;
  checkIntervalMinutes: number;
  lastText?: string | null;
  lastHash?: string | null;
  lastCheckedAt?: string | null;
  nextCheckAt?: string | null;
  hasUnseenDiff: boolean;
  lastChangedAt?: string | null;
}

export interface CreatePageMonitorPayload {
  articleId?: string | null;
  title?: string;
  url: string;
  cssSelector?: string;
  mode?: MonitorMode;
  useBrowser?: boolean;
  checkIntervalMinutes?: number;
}

export interface PageChangeSnapshot {
  id: string;
  previousText: string;
  newText: string;
  diffLines: string[];
  detectedAt: string;
}

export interface PageDiffResponse {
  monitor: PageMonitor;
  snapshots: PageChangeSnapshot[];
}

@Injectable({ providedIn: 'root' })
export class WatchlistService {
  private http = inject(HttpClient);
  private apiBaseUrl = inject(API_BASE_URL);
  private apiUrl = `${this.apiBaseUrl}/watchlist`;

  monitors = signal<PageMonitor[]>([]);
  unseenCount = signal<number>(0);

  getMonitors(): Promise<PageMonitor[]> {
    return firstValueFrom(this.http.get<PageMonitor[]>(this.apiUrl)).then((items) => {
      const list = items || [];
      this.monitors.set(list);
      this.unseenCount.set(list.filter((m) => m.hasUnseenDiff).length);
      return list;
    });
  }

  createMonitor(payload: CreatePageMonitorPayload): Promise<PageMonitor> {
    return firstValueFrom(this.http.post<PageMonitor>(this.apiUrl, payload)).then((created) => {
      this.monitors.update((list) => [created, ...list]);
      this.unseenCount.set(this.monitors().filter((m) => m.hasUnseenDiff).length);
      return created;
    });
  }

  deleteMonitor(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.apiUrl}/${id}`)).then(() => {
      this.monitors.update((list) => list.filter((m) => m.id !== id));
      this.unseenCount.set(this.monitors().filter((m) => m.hasUnseenDiff).length);
    });
  }

  checkNow(id: string): Promise<PageMonitor & { changed?: boolean }> {
    return firstValueFrom(
      this.http.post<PageMonitor & { changed?: boolean }>(`${this.apiUrl}/${id}/check`, {}),
    ).then((updated) => {
      this.monitors.update((list) => list.map((m) => (m.id === id ? { ...m, ...updated } : m)));
      this.unseenCount.set(this.monitors().filter((m) => m.hasUnseenDiff).length);
      return updated;
    });
  }

  getDiff(id: string): Promise<PageDiffResponse> {
    return firstValueFrom(this.http.get<PageDiffResponse>(`${this.apiUrl}/${id}/diff`));
  }

  markSeen(id: string): Promise<PageMonitor> {
    return firstValueFrom(this.http.post<PageMonitor>(`${this.apiUrl}/${id}/mark-seen`, {})).then(
      (updated) => {
        this.monitors.update((list) =>
          list.map((m) => (m.id === id ? { ...m, ...updated, hasUnseenDiff: false } : m)),
        );
        this.unseenCount.set(this.monitors().filter((m) => m.hasUnseenDiff).length);
        return updated;
      },
    );
  }
}
