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
import { TrafficSource } from '../enums/traffic-source.enum.js';

@Index(['createdAt', 'source'])
@Index(['eventId', 'createdAt', 'source'])
@Index(['sessionKey', 'eventId', 'createdAt'])
@Entity('traffic_visits')
export class TrafficVisit {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'event_id', type: 'int', nullable: true })
  eventId: number | null;

  @ManyToOne(() => Event, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'event_id' })
  event: Relation<Event> | null;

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

  @Column({ type: 'varchar', length: 500, nullable: true })
  referrer: string | null;

  @Column({
    name: 'landing_path',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  landingPath: string | null;

  @Column({ name: 'session_key', type: 'varchar', length: 80, nullable: true })
  sessionKey: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
