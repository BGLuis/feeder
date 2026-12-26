import { Article } from '../feeds/entities/article.entity';
import { UserArticleState } from '../feeds/entities/user-article-state.entity';
import { SourceResponse } from '../feeds/source-response.helper';

export type IntelligenceArticle = Article;

export type IntelligenceUserArticleState = UserArticleState;

export type ScoredArticle<T extends Article = Article> = T & {
  relevanceScore: number;
  isClickbait: boolean;
};

export interface ModelStatusResponse {
  relevantCount: number;
  clickbaitCount: number;
  isActive: boolean;
}

export interface ModelResetResponse extends ModelStatusResponse {
  success: boolean;
  reset: boolean;
}

export interface StoryClusterResponse {
  clusterId: string;
  representativeArticleId: string | null;
  topicLabel: string;
  articleCount: number;
  sourceNames: string[];
  articles: Array<Omit<Article, 'source'> & { source: SourceResponse }>;
}

export interface ProcessArticleJobPayload {
  articleId: string;
  sourceId?: string;
}

export interface RefreshTrendingJobPayload {
  windowHours?: number;
}
