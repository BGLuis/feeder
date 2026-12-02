import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  Index,
  type Relation,
} from 'typeorm';
import { User } from './user.entity';

@Entity()
export class UserCredential {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, (user) => user.credentials, { onDelete: 'CASCADE' })
  user: Relation<User>;

  @Index('UQ_user_credential_credentialID', { unique: true })
  @Column()
  credentialID: string;

  @Column('blob')
  credentialPublicKey: Buffer;

  @Column('int')
  counter: number;

  @Column('json', { nullable: true })
  transports: any;

  @Column({ type: 'varchar', length: 255, nullable: true })
  webAuthnUserID?: string | null;
}
