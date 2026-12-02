import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('story_cluster')
export class StoryCluster {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 36, nullable: true })
  representativeArticleId: string | null;

  @Column({ type: 'varchar', length: 512 })
  topicLabel: string;

  @Column({ type: 'int', default: 1 })
  articleCount: number;

  @Column('json')
  sourceNames: string[];

  @Column({ type: 'datetime', nullable: true })
  firstPublishedAt: Date | null;

  @Index()
  @Column({ type: 'datetime', nullable: true })
  lastPublishedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
