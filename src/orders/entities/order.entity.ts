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
import { TrafficSource } from '../../analytics/enums/traffic-source.enum.js';
import { decimalTransformer } from '../../common/utils/typeorm-transformer.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { User } from '../../users/entities/user.entity.js';
import type { Ticket } from '../../tickets/entities/ticket.entity.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import type { OrderItem } from './order-item.entity.js';

@Index(['userId', 'status', 'createdAt'])
@Index(['eventId', 'status'])
@Index(['status', 'expiresAt'])
@Index(['trafficSource', 'status', 'createdAt'])
@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'order_code', type: 'varchar', length: 50, unique: true })
  orderCode: string;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({ name: 'event_id', type: 'int' })
  eventId: number;

  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event>;

  @Column({
    name: 'subtotal_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  subtotalAmount: number;

  @Column({
    name: 'organizer_discount_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  organizerDiscountAmount: number;

  @Column({
    name: 'platform_discount_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  platformDiscountAmount: number;

  @Column({
    name: 'voucher_code',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  voucherCode: string | null;

  @Column({
    name: 'total_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    transformer: decimalTransformer,
  })
  totalAmount: number;

  @Column({
    name: 'platform_fee',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  platformFee: number;

  @Column({
    name: 'organizer_net_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  organizerNetAmount: number;

  @Index()
  @Column({
    type: 'enum',
    enum: OrderStatus,
    default: OrderStatus.PENDING,
  })
  status: OrderStatus;

  @Column({
    name: 'payment_method',
    type: 'varchar',
    length: 50,
    default: 'VIETQR',
  })
  paymentMethod: string;

  @Column({
    name: 'payment_ref',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  paymentRef: string | null;

  @Column({ name: 'paid_at', type: 'datetime', nullable: true })
  paidAt: Date | null;

  @Column({ name: 'expires_at', type: 'datetime', nullable: true })
  expiresAt: Date | null;

  @Column({
    name: 'traffic_source',
    type: 'enum',
    enum: TrafficSource,
    default: TrafficSource.DIRECT,
  })
  trafficSource: TrafficSource;

  @Column({ name: 'utm_source', type: 'varchar', length: 100, nullable: true })
  utmSource: string | null;

  @Column({ name: 'utm_medium', type: 'varchar', length: 100, nullable: true })
  utmMedium: string | null;

  @Column({
    name: 'utm_campaign',
    type: 'varchar',
    length: 150,
    nullable: true,
  })
  utmCampaign: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  referrer: string | null;

  @Column({ name: 'session_key', type: 'varchar', length: 80, nullable: true })
  sessionKey: string | null;

  @OneToMany('OrderItem', 'order')
  items: Relation<OrderItem[]>;

  @OneToMany('Ticket', 'order')
  tickets: Relation<Ticket[]>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
