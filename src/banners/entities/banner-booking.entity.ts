import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Event } from '../../events/entities/event.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { BannerBookingStatus } from '../enums/banner-booking-status.enum.js';

@Entity('banner_bookings')
@Index(['slotNumber', 'status', 'startAt', 'endAt'])
export class BannerBooking {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'booking_code', type: 'varchar', length: 32, unique: true })
  bookingCode: string;

  @Index()
  @Column({ name: 'event_id', type: 'int' })
  eventId: number;

  @ManyToOne(() => Event, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event>;

  @Index()
  @Column({ name: 'organizer_id', type: 'int' })
  organizerId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organizer_id' })
  organizer: Relation<User>;

  @Column({ name: 'slot_number', type: 'int' })
  slotNumber: number;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: string;

  @Column({ name: 'start_at', type: 'datetime' })
  startAt: Date;

  @Column({ name: 'end_at', type: 'datetime' })
  endAt: Date;

  @Column({
    type: 'enum',
    enum: BannerBookingStatus,
    default: BannerBookingStatus.PENDING_APPROVAL,
  })
  status: BannerBookingStatus;

  @Column({ name: 'payment_expires_at', type: 'datetime', nullable: true })
  paymentExpiresAt: Date | null;

  @Column({ name: 'paid_at', type: 'datetime', nullable: true })
  paidAt: Date | null;

  @Column({ name: 'payment_ref', type: 'varchar', length: 100, nullable: true })
  paymentRef: string | null;

  @Column({ name: 'approved_by', type: 'int', nullable: true })
  approvedBy: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'approved_by' })
  approver: Relation<User | null>;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
