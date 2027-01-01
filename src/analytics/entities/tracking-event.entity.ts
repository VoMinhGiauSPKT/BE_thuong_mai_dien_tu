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
import { Order } from '../../orders/entities/order.entity.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { TrackingEventName } from '../enums/tracking-event-name.enum.js';
import { TrafficSource } from '../enums/traffic-source.enum.js';

@Index(['eventName', 'createdAt'])
@Index(['eventId', 'eventName', 'createdAt'])
@Index(['source', 'eventName', 'createdAt'])
@Index(['sessionKey', 'eventName', 'eventId', 'createdAt'])
@Entity('tracking_events')
export class TrackingEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'event_id', type: 'int', nullable: true })
  eventId: number | null;

  @ManyToOne(() => Event, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event> | null;

  @Column({ name: 'ticket_tier_id', type: 'int', nullable: true })
  ticketTierId: number | null;

  @ManyToOne(() => TicketTier, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'ticket_tier_id' })
  ticketTier: Relation<TicketTier> | null;

  @Column({ name: 'order_id', type: 'int', nullable: true })
  orderId: number | null;

  @ManyToOne(() => Order, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order> | null;

  @Column({
    name: 'event_name',
    type: 'enum',
    enum: TrackingEventName,
  })
  eventName: TrackingEventName;

  @Column({
    type: 'enum',
    enum: TrafficSource,
    default: TrafficSource.DIRECT,
  })
  source: TrafficSource;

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

  @Column({ name: 'element_key', type: 'varchar', length: 80, nullable: true })
  elementKey: string | null;

  @Column({ name: 'session_key', type: 'varchar', length: 80, nullable: true })
  sessionKey: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
