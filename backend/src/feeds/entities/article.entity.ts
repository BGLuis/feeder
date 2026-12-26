import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  OneToMany,
  type Relation,
} from 'typeorm';
import { Source } from './source.entity';
import { UserArticleState } from './user-article-state.entity';

export enum ArticleKind {
  ARTICLE = 'ARTICLE',
  DIGEST = 'DIGEST',
  NOTICE = 'NOTICE',
}

export interface ArticleBatchItem {
  title: string;
  url: string;
  meta?: Record<string, any>;
}

export interface ArticleEntityMention {
  text: string;
  label: 'PER' | 'ORG' | 'LOC';
}

@Entity()
// Fast "does this article already exist for this source" lookup (the dedupe
// query). Kept non-unique so `synchronize: true` still applies on databases
// that already contain duplicate (source, url) rows; promote to UNIQUE via a
// migration after cleaning those up. App-level dedupe + an ER_DUP_ENTRY catch
// in ScraperProcessor.saveArticle still guard against races.
@Index(['source', 'url'])
@Index(['title', 'content'], { fulltext: true })
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Source, (source) => source.articles, { onDelete: 'CASCADE' })
  source: Relation<Source>;

  @Column({
    type: 'enum',
    enum: ArticleKind,
    default: ArticleKind.ARTICLE,
  })
  kind: ArticleKind;

  @Column({ length: 512 })
  title: string;

  @Column({ length: 700 })
  url: string;

  @Column('text', { nullable: true })
  content: string;

  @Column('text', { nullable: true })
  imageUrl: string | null;

  @Column('json', { nullable: true })
  batchItems: ArticleBatchItem[] | null;

  @Column('json', { nullable: true })
  extractiveSummary: string[] | null;

  @Column('json', { nullable: true })
  autoTags: string[] | null;

  @Column('json', { nullable: true })
  entities: ArticleEntityMention[] | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  simhash: string | null;

  @Index()
  @Column({ type: 'varchar', length: 36, nullable: true })
  clusterId: string | null;

  @Index()
  @Column({ type: 'datetime', nullable: true })
  publishedAt: Date;

  // Articles stored before this column existed have the time it was added.
  @CreateDateColumn({ nullable: true })
  createdAt: Date | null;

  @OneToMany(() => UserArticleState, (state) => state.article)
  userStates: Relation<UserArticleState>[];
}
