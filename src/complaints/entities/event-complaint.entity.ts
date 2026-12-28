import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Event } from '../../events/entities/event.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { ComplaintStatus } from '../enums/complaint-status.enum.js';
import { ComplaintTarget } from '../enums/complaint-target.enum.js';
import type { ComplaintTicketTier } from './complaint-ticket-tier.entity.js';

@Unique(['userId', 'eventId', 'target'])
@Index(['eventId', 'status', 'createdAt'])
@Index(['target', 'status', 'createdAt'])
@Index(['userId', 'createdAt'])
@Index(['status', 'createdAt'])
@Entity('event_complaints')
export class EventComplaint {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'event_id', type: 'int' })
  eventId: number;

  @ManyToOne(() => Event, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event>;

  @Column({
    type: 'enum',
    enum: ComplaintTarget,
    default: ComplaintTarget.ADMIN,
  })
  target: ComplaintTarget;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ name: 'image_url', type: 'varchar', length: 500, nullable: true })
  imageUrl: string | null;

  @Column({
    type: 'enum',
    enum: ComplaintStatus,
    default: ComplaintStatus.PENDING,
  })
  status: ComplaintStatus;

  @Column({ name: 'organizer_reply', type: 'text', nullable: true })
  organizerReply: string | null;

  @Column({ name: 'organizer_replied_at', type: 'datetime', nullable: true })
  organizerRepliedAt: Date | null;

  @Column({ name: 'admin_reply', type: 'text', nullable: true })
  adminReply: string | null;

  @Column({ name: 'admin_replied_at', type: 'datetime', nullable: true })
  adminRepliedAt: Date | null;

  @Column({ name: 'intake_reply', type: 'text', nullable: true })
  intakeReply: string | null;

  @Column({ name: 'intake_replied_at', type: 'datetime', nullable: true })
  intakeRepliedAt: Date | null;

  @Column({ name: 'handled_by', type: 'int', nullable: true })
  handledBy: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'handled_by' })
  handler: Relation<User | null>;

  @Column({ name: 'handled_at', type: 'datetime', nullable: true })
  handledAt: Date | null;

  @OneToMany('ComplaintTicketTier', 'complaint', { cascade: ['insert'] })
  complaintTicketTiers: Relation<ComplaintTicketTier[]>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
