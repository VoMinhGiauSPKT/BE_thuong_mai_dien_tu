import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  type Relation,
} from 'typeorm';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import type { EventComplaint } from './event-complaint.entity.js';

@Unique(['complaintId', 'ticketTierId'])
@Index(['ticketTierId'])
@Entity('complaint_ticket_tiers')
export class ComplaintTicketTier {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'complaint_id', type: 'int' })
  complaintId: number;

  @ManyToOne('EventComplaint', 'complaintTicketTiers', {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'complaint_id' })
  complaint: Relation<EventComplaint>;

  @Column({ name: 'ticket_tier_id', type: 'int', nullable: true })
  ticketTierId: number | null;

  @ManyToOne(() => TicketTier, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ticket_tier_id' })
  ticketTier: Relation<TicketTier | null>;

  @Column({ name: 'tier_name_snapshot', type: 'varchar', length: 100 })
  tierNameSnapshot: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
