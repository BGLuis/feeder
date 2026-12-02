import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import type {
  AlertCondition,
  AlertMatchMode,
  AlertScopeType,
} from '../rule-evaluator';

@Entity()
@Index(['user', 'isActive'])
export class AlertRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Column({ length: 200 })
  name: string;

  @Column({ default: true })
  isActive: boolean;

  @Column({
    type: 'enum',
    enum: ['ALL', 'CUSTOM_FEED', 'TAG', 'SOURCE', 'WATCHLIST'],
    default: 'ALL',
  })
  scopeType: AlertScopeType;

  @Column({ type: 'varchar', length: 255, nullable: true })
  scopeValue: string | null;

  @Column({
    type: 'enum',
    enum: ['ALL', 'ANY'],
    default: 'ALL',
  })
  matchMode: AlertMatchMode;

  @Column('json')
  conditions: AlertCondition[];

  @Column({ default: true })
  notifyInApp: boolean;

  @Column('json', { nullable: true })
  webhookIds: string[] | null;

  @Column({ type: 'int', default: 0 })
  matchCount: number;

  @Column({ type: 'datetime', nullable: true })
  lastMatchedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
