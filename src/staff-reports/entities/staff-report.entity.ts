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
import { Event } from '../../events/entities/event.entity.js';
import { Order } from '../../orders/entities/order.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { StaffReportStatus } from '../enums/staff-report-status.enum.js';
import type { StaffReportOrder } from './staff-report-order.entity.js';

@Index(['organizerId', 'status', 'createdAt'])
@Index(['staffId', 'createdAt'])
@Index(['eventId', 'createdAt'])
@Index(['orderId'])
@Entity('staff_reports')
export class StaffReport {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'organizer_id', type: 'int' })
  organizerId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organizer_id' })
  organizer: Relation<User>;

  @Column({ name: 'staff_id', type: 'int' })
  staffId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staff: Relation<User>;

  @Column({ name: 'event_id', type: 'int' })
  eventId: number;

  @ManyToOne(() => Event, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event>;

  @Column({ name: 'order_id', type: 'int', nullable: true })
  orderId: number | null;

  @ManyToOne(() => Order, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order | null>;

  @Column({
    name: 'order_code_snapshot',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  orderCodeSnapshot: string | null;

  @Column({ type: 'text' })
  note: string;

  @Column({ name: 'image_url', type: 'varchar', length: 500, nullable: true })
  imageUrl: string | null;

  @Column({
    type: 'enum',
    enum: StaffReportStatus,
    default: StaffReportStatus.OPEN,
  })
  status: StaffReportStatus;

  @Column({ name: 'organizer_note', type: 'text', nullable: true })
  organizerNote: string | null;

  @Column({ name: 'handled_by', type: 'int', nullable: true })
  handledBy: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'handled_by' })
  handler: Relation<User | null>;

  @Column({ name: 'handled_at', type: 'datetime', nullable: true })
  handledAt: Date | null;

  @OneToMany('StaffReportOrder', 'report', { cascade: ['insert'] })
  reportOrders: Relation<StaffReportOrder[]>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
