import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  Index,
  type Relation,
} from 'typeorm';
import { User } from '../../auth/entities/user.entity';

export enum NotificationKind {
  FEED = 'FEED',
  RULE = 'RULE',
  PAGE_DIFF = 'PAGE_DIFF',
  TRENDING = 'TRENDING',
  DIGEST = 'DIGEST',
  NOTICE = 'NOTICE',
}

@Entity()
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Column({
    type: 'enum',
    enum: NotificationKind,
    default: NotificationKind.FEED,
  })
  kind: NotificationKind;

  @Column({ length: 512 })
  title: string;

  @Column({ type: 'text', nullable: true })
  body: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  url: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  sourceName: string | null;

  @Index()
  @Column({ default: false })
  isRead: boolean;

  @Index()
  @CreateDateColumn()
  createdAt: Date;
}
