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
import { Event } from '../../events/entities/event.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { EventPayoutStatus } from '../enums/event-payout-status.enum.js';

@Index(['eventId', 'status'])
@Index(['organizerId', 'paidAt'])
@Entity('event_payouts')
export class EventPayout {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'event_id', type: 'int' })
  eventId: number;

  @ManyToOne(() => Event, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event>;

  @Column({ name: 'organizer_id', type: 'int' })
  organizerId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'organizer_id' })
  organizer: Relation<User>;

  @Column({
    type: 'decimal',
    precision: 15,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  @Column({
    name: 'gross_revenue_snapshot',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  grossRevenueSnapshot: number;

  @Column({
    name: 'platform_fee_snapshot',
    type: 'decimal',
    precision: 15,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  platformFeeSnapshot: number;

  @Column({ name: 'transfer_ref', type: 'varchar', length: 100 })
  transferRef: string;

  @Column({
    name: 'proof_image_url',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  proofImageUrl: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Index()
  @Column({
    type: 'enum',
    enum: EventPayoutStatus,
    default: EventPayoutStatus.COMPLETED,
  })
  status: EventPayoutStatus;

  @Column({ name: 'paid_by', type: 'int' })
  paidBy: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'paid_by' })
  payer: Relation<User>;

  @Column({ name: 'paid_at', type: 'datetime' })
  paidAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
