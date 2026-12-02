import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../api.token';
import { ArticleItem } from './feeds.service';

export interface TrendingTopic {
  id?: string;
  term: string;
  zScore: number;
  burstMultiplier: number;
  sourcesCount: number;
  windowHours: number;
  detectedAt?: string;
  sampleArticleIds?: string[] | null;
  isActive?: boolean;
}

export interface StoryClusterResponse {
  clusterId: string;
  representativeArticleId: string;
  topicLabel: string;
  articleCount: number;
  sourceNames: string[];
  articles: ArticleItem[];
}

export interface ModelStatus {
  relevantCount: number;
  clickbaitCount: number;
  isActive: boolean;
}

@Injectable({ providedIn: 'root' })
export class IntelligenceService {
  private http = inject(HttpClient);
  private apiBaseUrl = inject(API_BASE_URL);
  private apiUrl = `${this.apiBaseUrl}/intelligence`;

  getTrending(): Promise<TrendingTopic[]> {
    return firstValueFrom(this.http.get<TrendingTopic[]>(`${this.apiUrl}/trending`));
  }

  getCluster(clusterId: string): Promise<StoryClusterResponse> {
    return firstValueFrom(
      this.http.get<StoryClusterResponse>(`${this.apiUrl}/clusters/${clusterId}`),
    );
  }

  getModelStatus(): Promise<ModelStatus> {
    return firstValueFrom(this.http.get<ModelStatus>(`${this.apiUrl}/model-status`));
  }

  resetModel(): Promise<{ reset?: boolean; success?: boolean }> {
    return firstValueFrom(
      this.http.post<{ reset?: boolean; success?: boolean }>(`${this.apiUrl}/model-reset`, {}),
    );
  }
}
