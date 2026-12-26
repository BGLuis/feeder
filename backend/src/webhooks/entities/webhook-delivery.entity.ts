import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Webhook } from './webhook.entity';

@Entity()
@Index(['webhook', 'createdAt'])
export class WebhookDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Webhook, { nullable: false, onDelete: 'CASCADE' })
  webhook: Relation<Webhook>;

  // Null when no response arrived (network error, timeout, blocked URL).
  @Column({ type: 'int', nullable: true })
  statusCode: number | null;

  @Column()
  durationMs: number;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
