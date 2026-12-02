import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('trending_topic')
export class TrendingTopic {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 128 })
  term: string;

  @Column({ type: 'double' })
  zScore: number;

  @Column({ type: 'double' })
  burstMultiplier: number;

  @Column({ type: 'int' })
  sourcesCount: number;

  @Column({ type: 'int', default: 24 })
  windowHours: number;

  @Column('json', { nullable: true })
  sampleArticleIds: string[] | null;

  @Index()
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Index()
  @CreateDateColumn()
  detectedAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
