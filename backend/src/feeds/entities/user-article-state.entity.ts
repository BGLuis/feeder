import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  UpdateDateColumn,
  Index,
  type Relation,
} from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import { Article } from './article.entity';

export enum ArticleFeedback {
  RELEVANT = 'RELEVANT',
  CLICKBAIT = 'CLICKBAIT',
}

@Entity()
@Index(['user', 'article'], { unique: true })
export class UserArticleState {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, (user) => user.articleStates, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @ManyToOne(() => Article, (article) => article.userStates, {
    onDelete: 'CASCADE',
  })
  article: Relation<Article>;

  @Column({ default: false })
  isRead: boolean;

  @Column({ default: false })
  isSaved: boolean;

  @Column({
    type: 'enum',
    enum: ArticleFeedback,
    nullable: true,
  })
  feedback: ArticleFeedback | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
