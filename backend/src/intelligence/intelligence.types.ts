import { Article } from '../feeds/entities/article.entity';
import { UserArticleState } from '../feeds/entities/user-article-state.entity';
import { ExtractedEntity } from './algorithms/yake-ner';
import { ArticleFeedback } from './algorithms/classifier';

export type IntelligenceArticle = Article & {
  kind?: 'ARTICLE' | 'DIGEST' | 'NOTICE';
  batchItems?: Array<{
    title: string;
    url: string;
    meta?: Record<string, any>;
  }> | null;
  extractiveSummary?: string[] | null;
  autoTags?: string[] | null;
  entities?: ExtractedEntity[] | null;
  simhash?: string | null;
  clusterId?: string | null;
};

export type IntelligenceUserArticleState = UserArticleState & {
  feedback?: ArticleFeedback | null;
  updatedAt?: Date;
};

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
  articles: IntelligenceArticle[];
}

export interface ProcessArticleJobPayload {
  articleId: string;
  sourceId?: string;
}

export interface RefreshTrendingJobPayload {
  windowHours?: number;
}
