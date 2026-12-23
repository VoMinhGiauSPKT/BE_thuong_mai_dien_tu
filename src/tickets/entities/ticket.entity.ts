import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Event } from '../../events/entities/event.entity.js';
import { OrderItem } from '../../orders/entities/order-item.entity.js';
import { Order } from '../../orders/entities/order.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';
import { TicketTier } from './ticket-tier.entity.js';

@Index(['userId', 'eventId'])
@Entity('tickets')
export class Ticket {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @ManyToOne(() => Order, (order) => order.tickets, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order>;

  @Index()
  @Column({ name: 'order_item_id', type: 'int' })
  orderItemId: number;

  @ManyToOne(() => OrderItem, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'order_item_id' })
  orderItem: Relation<OrderItem>;

  @Index()
  @Column({ name: 'event_id', type: 'int' })
  eventId: number;

  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event>;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Index()
  @Column({ name: 'ticket_tier_id', type: 'int' })
  ticketTierId: number;

  @ManyToOne(() => TicketTier, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'ticket_tier_id' })
  ticketTier: Relation<TicketTier>;

  @Column({ name: 'ticket_code', type: 'varchar', length: 64, unique: true })
  ticketCode: string;

  @Index()
  @Column({
    type: 'enum',
    enum: TicketStatus,
    default: TicketStatus.VALID,
  })
  status: TicketStatus;

  @Column({ name: 'checked_in_at', type: 'datetime', nullable: true })
  checkedInAt: Date | null;

  @Column({ name: 'checked_in_by', type: 'int', nullable: true })
  checkedInBy: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'checked_in_by' })
  checker: Relation<User | null>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
