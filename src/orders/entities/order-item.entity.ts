import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { decimalTransformer } from '../../common/utils/typeorm-transformer.util.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { Order } from './order.entity.js';

@Entity('order_items')
export class OrderItem {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @ManyToOne(() => Order, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order>;

  @Index()
  @Column({ name: 'ticket_tier_id', type: 'int' })
  ticketTierId: number;

  @ManyToOne(() => TicketTier, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'ticket_tier_id' })
  ticketTier: Relation<TicketTier>;

  @Column({ name: 'tier_name', type: 'varchar', length: 100 })
  tierName: string;

  @Column({
    name: 'unit_price',
    type: 'decimal',
    precision: 15,
    scale: 2,
    transformer: decimalTransformer,
  })
  unitPrice: number;

  @Column({ type: 'int' })
  quantity: number;

  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    transformer: decimalTransformer,
  })
  subtotal: number;
}
