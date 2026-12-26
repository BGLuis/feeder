import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  OneToMany,
  Relation,
} from 'typeorm';
import { Subscription } from './subscription.entity';
import { Article } from './article.entity';

export enum SourceType {
  RSS = 'RSS',
  SCRAPE = 'SCRAPE',
  API = 'API',
}

export enum DeliveryMode {
  INDIVIDUAL = 'INDIVIDUAL',
  DIGEST = 'DIGEST',
  NOTICE = 'NOTICE',
}

export interface SourceApiConfig {
  method?: 'GET' | 'POST';
  headers?: Record<string, string> | string;
  body?: any;
  itemsPath?: string;
  idPath?: string;
  titlePath?: string;
  urlPath?: string;
  urlTemplate?: string;
  contentPath?: string;
  imagePath?: string;
  datePath?: string;
}

export const SOURCE_VALIDATOR_MAX = 255;

@Entity()
export class Source {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 2048 })
  url: string;

  @Column()
  name: string;

  @Column({ type: 'enum', enum: SourceType, default: SourceType.RSS })
  type: SourceType;

  @Column({
    type: 'enum',
    enum: DeliveryMode,
    default: DeliveryMode.INDIVIDUAL,
  })
  deliveryMode: DeliveryMode;

  @Column({ default: false })
  isPrivate: boolean;

  @Column('json', { nullable: true })
  selectors: any;

  @Column('json', { nullable: true })
  apiConfig: SourceApiConfig | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  lastSnapshotHash: string | null;

  @Column({ nullable: true })
  userScheduleHint: string;

  @Column({ nullable: true })
  cronSchedule: string;

  @Index()
  @Column({ type: 'datetime', nullable: true })
  nextFetchAt: Date;

  @Column({ type: 'datetime', nullable: true })
  lastFetchAt: Date;

  @Column({ default: 0 })
  consecutiveMisses: number;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @Column({ type: 'datetime', nullable: true })
  lastErrorAt: Date | null;

  @Column({ type: 'varchar', length: SOURCE_VALIDATOR_MAX, nullable: true })
  etag: string | null;

  @Column({ type: 'varchar', length: SOURCE_VALIDATOR_MAX, nullable: true })
  lastModified: string | null;

  @OneToMany(() => Subscription, (subscription) => subscription.source)
  subscriptions: Relation<Subscription>[];

  @OneToMany(() => Article, (article) => article.source)
  articles: Relation<Article>[];
}
