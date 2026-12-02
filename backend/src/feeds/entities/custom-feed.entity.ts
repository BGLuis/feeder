import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  type Relation,
} from 'typeorm';
import { User } from '../../auth/entities/user.entity';

export enum CustomFeedMatchMode {
  ANY = 'ANY',
  ALL = 'ALL',
}

export enum DeliveryOverride {
  INHERIT = 'INHERIT',
  INDIVIDUAL = 'INDIVIDUAL',
  DIGEST = 'DIGEST',
  NOTICE = 'NOTICE',
}

export enum CustomFeedNotifyMode {
  INSTANT = 'INSTANT',
  DAILY_DIGEST = 'DAILY_DIGEST',
  ALERTS_ONLY = 'ALERTS_ONLY',
}

@Entity()
export class CustomFeed {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Column({ length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  icon: string | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  color: string | null;

  @Column('json', { nullable: true })
  subscriptionIds: string[] | null;

  @Column('json', { nullable: true })
  tags: string[] | null;

  @Column({
    type: 'enum',
    enum: CustomFeedMatchMode,
    default: CustomFeedMatchMode.ANY,
  })
  matchMode: CustomFeedMatchMode;

  @Column({
    type: 'enum',
    enum: DeliveryOverride,
    default: DeliveryOverride.INHERIT,
  })
  deliveryOverride: DeliveryOverride;

  @Column({ default: false })
  notifyEnabled: boolean;

  @Column({
    type: 'enum',
    enum: CustomFeedNotifyMode,
    default: CustomFeedNotifyMode.INSTANT,
  })
  notifyMode: CustomFeedNotifyMode;

  @Column({ length: 32, default: 'comfortable' })
  defaultDensity: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
