import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../enums/security-event-type.enum.js';

@Entity('security_logs')
@Index('idx_security_logs_type_created', ['eventType', 'createdAt'])
@Index('idx_security_logs_severity_created', ['severity', 'createdAt'])
export class SecurityLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Index('idx_security_logs_event_type')
  @Column({
    name: 'event_type',
    type: 'enum',
    enum: SecurityEventType,
  })
  eventType: SecurityEventType;

  @Column({
    type: 'enum',
    enum: SecurityLogSeverity,
    default: SecurityLogSeverity.INFO,
  })
  severity: SecurityLogSeverity;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @Column({
    name: 'actor_email',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  actorEmail: string | null;

  @Column({
    name: 'target_code',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  targetCode: string | null;

  @Column({
    name: 'ip_address',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  ipAddress: string | null;

  @Column({ type: 'text' })
  detail: string;

  @Index('idx_security_logs_created_at')
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
