import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../api.token';

export interface QueueCounts {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
}

export interface AdminOverview {
  db: { status: string; latencyMs: number };
  redis: { status: string };
  totalArticles: number;
  totalSources: number;
  activeSourcesCount: number;
  dormantSourcesCount: number;
  queues: {
    scraper: QueueCounts;
    webhooks: QueueCounts;
    intelligence: QueueCounts;
  };
  recentLogs: string[];
}

export interface FailingSource {
  id: string;
  name: string | null;
  url: string | null;
  type: string;
  isPrivate: boolean;
  lastError: string | null;
  lastErrorAt: string | null;
  consecutiveMisses: number;
  nextFetchAt: string | null;
  subscriberCount: number;
}

@Injectable({ providedIn: 'root' })
export class AdminService {
  private http = inject(HttpClient);
  private apiBaseUrl = inject(API_BASE_URL);
  private apiUrl = `${this.apiBaseUrl}/admin`;

  getOverview(): Promise<AdminOverview> {
    return firstValueFrom(this.http.get<AdminOverview>(`${this.apiUrl}/overview`));
  }

  getFailingSources(): Promise<FailingSource[]> {
    return firstValueFrom(this.http.get<FailingSource[]>(`${this.apiUrl}/sources/failing`));
  }

  fetchAll(): Promise<{ queuedCount: number }> {
    return firstValueFrom(
      this.http.post<{ queuedCount: number }>(`${this.apiUrl}/fetch-all`, {}),
    );
  }

  pruneDormantSources(): Promise<{ deletedCount: number }> {
    return firstValueFrom(
      this.http.delete<{ deletedCount: number }>(`${this.apiUrl}/dormant-sources`),
    );
  }
}
