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
import { decimalTransformer } from '../../common/utils/typeorm-transformer.util.js';
import { Order } from '../../orders/entities/order.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { VoucherUsageStatus } from '../enums/voucher-usage-status.enum.js';
import { Voucher } from './voucher.entity.js';

@Index(['voucherId', 'userId', 'status'])
@Index(['orderId', 'status'])
@Entity('voucher_usages')
export class VoucherUsage {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'voucher_id', type: 'int' })
  voucherId: number;

  @ManyToOne(() => Voucher, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'voucher_id' })
  voucher: Relation<Voucher>;

  @Column({ name: 'order_id', type: 'int', unique: true })
  orderId: number;

  @ManyToOne(() => Order, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order>;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({
    name: 'issuer_type',
    type: 'enum',
    enum: VoucherIssuerType,
  })
  issuerType: VoucherIssuerType;

  @Column({
    name: 'discount_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    transformer: decimalTransformer,
  })
  discountAmount: number;

  @Column({
    type: 'enum',
    enum: VoucherUsageStatus,
    default: VoucherUsageStatus.RESERVED,
  })
  status: VoucherUsageStatus;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
