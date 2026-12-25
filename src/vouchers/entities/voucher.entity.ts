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
import { Category } from '../../categories/entities/category.entity.js';
import { decimalTransformer } from '../../common/utils/typeorm-transformer.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { VoucherDiscountType } from '../enums/voucher-discount-type.enum.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from '../enums/voucher-status.enum.js';
import { VoucherVisibility } from '../enums/voucher-visibility.enum.js';

@Index(['issuerType', 'status'])
@Index(['organizerId', 'status'])
@Index(['eventId', 'status'])
@Index(['startAt', 'endAt'])
@Entity('vouchers')
export class Voucher {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 50, unique: true })
  code: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({
    name: 'issuer_type',
    type: 'enum',
    enum: VoucherIssuerType,
  })
  issuerType: VoucherIssuerType;

  @Column({ name: 'organizer_id', type: 'int', nullable: true })
  organizerId: number | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'organizer_id' })
  organizer: Relation<User> | null;

  @Column({ name: 'event_id', type: 'int', nullable: true })
  eventId: number | null;

  @ManyToOne(() => Event, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event> | null;

  @Column({ name: 'category_id', type: 'int', nullable: true })
  categoryId: number | null;

  @ManyToOne(() => Category, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'category_id' })
  category: Relation<Category> | null;

  @Column({
    name: 'discount_type',
    type: 'enum',
    enum: VoucherDiscountType,
  })
  discountType: VoucherDiscountType;

  @Column({
    name: 'discount_value',
    type: 'decimal',
    precision: 15,
    scale: 2,
    transformer: decimalTransformer,
  })
  discountValue: number;

  @Column({
    name: 'max_discount_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  maxDiscountAmount: number | null;

  @Column({
    name: 'min_order_amount',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  minOrderAmount: number;

  @Column({ name: 'usage_limit', type: 'int' })
  usageLimit: number;

  @Column({ name: 'used_count', type: 'int', default: 0 })
  usedCount: number;

  @Column({ name: 'per_user_limit', type: 'int', default: 1 })
  perUserLimit: number;

  @Column({
    type: 'enum',
    enum: VoucherVisibility,
    default: VoucherVisibility.PUBLIC,
  })
  visibility: VoucherVisibility;

  @Column({
    type: 'enum',
    enum: VoucherStatus,
    default: VoucherStatus.ACTIVE,
  })
  status: VoucherStatus;

  @Column({
    name: 'rejection_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  rejectionReason: string | null;

  @Column({
    name: 'pause_reason',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  pauseReason: string | null;

  @Column({ name: 'paused_by_id', type: 'int', nullable: true })
  pausedById: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'paused_by_id' })
  pausedBy: Relation<User> | null;

  @Column({ name: 'start_at', type: 'datetime' })
  startAt: Date;

  @Column({ name: 'end_at', type: 'datetime' })
  endAt: Date;

  @Column({ name: 'created_by_id', type: 'int' })
  createdById: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy: Relation<User>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
