import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  type Relation,
} from 'typeorm';
import { Order } from '../../orders/entities/order.entity.js';
import type { StaffReport } from './staff-report.entity.js';

@Unique(['reportId', 'orderId'])
@Index(['reportId'])
@Index(['orderId'])
@Entity('staff_report_orders')
export class StaffReportOrder {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'report_id', type: 'int' })
  reportId: number;

  @ManyToOne('StaffReport', 'reportOrders', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id' })
  report: Relation<StaffReport>;

  @Column({ name: 'order_id', type: 'int', nullable: true })
  orderId: number | null;

  @ManyToOne(() => Order, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order | null>;

  @Column({ name: 'order_code_snapshot', type: 'varchar', length: 50 })
  orderCodeSnapshot: string;
}
