import {
  Entity,
  PrimaryColumn,
  Column,
  Index,
  ManyToOne,
  type Relation,
} from 'typeorm';
import { Source } from './source.entity';

/**
 * What is left of an article the retention job deleted: just enough for the
 * scraper to recognise the URL if the feed still lists it, so it is not stored
 * and announced a second time. `id` is the id of the deleted article.
 */
@Entity()
@Index(['source', 'url'])
export class DeletedArticle {
  @PrimaryColumn({ length: 36 })
  id: string;

  @ManyToOne(() => Source, { onDelete: 'CASCADE' })
  source: Relation<Source>;

  @Column({ length: 700 })
  url: string;
}
