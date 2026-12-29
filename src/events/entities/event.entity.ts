import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Category } from '../../categories/entities/category.entity.js';
import { nullableDecimalTransformer } from '../../common/utils/typeorm-transformer.util.js';
import type { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { EventStatus } from '../enums/event-status.enum.js';

@Index(['status', 'startTime'])
@Index(['organizerId', 'status', 'createdAt'])
@Entity('events')
export class Event {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ name: 'category_id', type: 'int' })
  categoryId: number;

  @ManyToOne(() => Category, (category) => category.events, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category>;

  @Index()
  @Column({ name: 'organizer_id', type: 'int' })
  organizerId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organizer_id' })
  organizer: Relation<User>;

  @Column({ name: 'approved_by', type: 'int', nullable: true })
  approvedBy: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'approved_by' })
  approver: Relation<User | null>;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  slug: string;

  @Column({
    name: 'banner_url',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  bannerUrl: string | null;

  @Column({
    name: 'seat_map_url',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  seatMapUrl: string | null;

  @Column({ type: 'mediumtext' })
  description: string;

  @Column({ name: 'venue_name', type: 'varchar', length: 255 })
  venueName: string;

  @Column({ type: 'text' })
  address: string;

  @Index()
  @Column({ type: 'varchar', length: 100 })
  city: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  hotline: string | null;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 8,
    nullable: true,
    transformer: nullableDecimalTransformer,
  })
  latitude: number | null;

  @Column({
    type: 'decimal',
    precision: 11,
    scale: 8,
    nullable: true,
    transformer: nullableDecimalTransformer,
  })
  longitude: number | null;

  @Column({ name: 'start_time', type: 'datetime' })
  startTime: Date;

  @Column({ name: 'end_time', type: 'datetime' })
  endTime: Date;

  @Index()
  @Column({
    type: 'enum',
    enum: EventStatus,
    default: EventStatus.PENDING_APPROVAL,
  })
  status: EventStatus;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'view_count', type: 'int', default: 0 })
  viewCount: number;

  @OneToMany('TicketTier', 'event')
  ticketTiers: Relation<TicketTier[]>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
