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
import { VoucherCodeStatus } from '../enums/voucher-code-status.enum.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { Voucher } from './voucher.entity.js';

@Index(['voucherId', 'status'])
@Index(['voucherId', 'userId', 'status'])
@Entity('voucher_codes')
export class VoucherCode {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'voucher_id', type: 'int' })
  voucherId: number;

  @ManyToOne(() => Voucher, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'voucher_id' })
  voucher: Relation<Voucher>;

  @Column({ type: 'varchar', length: 64, unique: true })
  code: string;

  @Column({
    type: 'enum',
    enum: VoucherCodeStatus,
    default: VoucherCodeStatus.AVAILABLE,
  })
  status: VoucherCodeStatus;

  @Column({ name: 'order_id', type: 'int', unique: true, nullable: true })
  orderId: number | null;

  @ManyToOne(() => Order, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'order_id' })
  order: Relation<Order> | null;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User> | null;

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
    default: 0,
    transformer: decimalTransformer,
  })
  discountAmount: number;

  @Column({ name: 'reserved_at', type: 'datetime', nullable: true })
  reservedAt: Date | null;

  @Column({ name: 'used_at', type: 'datetime', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
