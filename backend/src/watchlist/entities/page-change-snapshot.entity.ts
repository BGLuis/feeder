import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { PageMonitor } from './page-monitor.entity';

@Entity()
@Index(['monitor', 'detectedAt'])
export class PageChangeSnapshot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PageMonitor, (monitor) => monitor.snapshots, {
    onDelete: 'CASCADE',
  })
  monitor: Relation<PageMonitor>;

  @Column({ type: 'text' })
  previousText: string;

  @Column({ type: 'text' })
  newText: string;

  @Column('json')
  diffLines: string[];

  @CreateDateColumn()
  detectedAt: Date;
}
