import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import { PageChangeSnapshot } from './page-change-snapshot.entity';

export type WatchlistMode = 'TEXT' | 'NUMBER';

@Entity()
@Index(['user', 'hasUnseenDiff'])
export class PageMonitor {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Column({ type: 'varchar', length: 36, nullable: true })
  articleId: string | null;

  @Column({ length: 512 })
  title: string;

  @Column({ length: 2048 })
  url: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  cssSelector: string | null;

  @Column({
    type: 'enum',
    enum: ['TEXT', 'NUMBER'],
    default: 'TEXT',
  })
  mode: WatchlistMode;

  @Column({ default: false })
  useBrowser: boolean;

  @Column({ type: 'int', default: 60 })
  checkIntervalMinutes: number;

  @Column({ type: 'text', nullable: true })
  lastText: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  lastHash: string | null;

  @Column({ type: 'datetime', nullable: true })
  lastCheckedAt: Date | null;

  @Index()
  @Column({ type: 'datetime', nullable: true })
  nextCheckAt: Date | null;

  @Column({ default: false })
  hasUnseenDiff: boolean;

  @Column({ type: 'datetime', nullable: true })
  lastChangedAt: Date | null;

  @OneToMany(() => PageChangeSnapshot, (snapshot) => snapshot.monitor)
  snapshots: Relation<PageChangeSnapshot>[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
