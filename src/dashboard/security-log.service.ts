import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { paginateQuery, toLikePattern } from '../common/utils/query.util.js';
import { GetSecurityLogsQueryDto } from './dto/get-security-logs-query.dto.js';
import { SecurityLog } from './entities/security-log.entity.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from './enums/security-event-type.enum.js';

export interface RecordSecurityLogInput {
  eventType: SecurityEventType;
  severity?: SecurityLogSeverity;
  userId?: number | null;
  actorEmail?: string | null;
  targetCode?: string | null;
  ipAddress?: string | null;
  detail: string;
}

const SECURITY_LOG_SORT_COLUMNS: Record<string, string> = {
  id: 'log.id',
  eventType: 'log.eventType',
  severity: 'log.severity',
  createdAt: 'log.createdAt',
};

@Injectable()
export class SecurityLogService {
  constructor(
    @InjectRepository(SecurityLog)
    private readonly logRepo: Repository<SecurityLog>,
  ) {}

  async logEvent(input: RecordSecurityLogInput): Promise<void> {
    try {
      const entry = this.logRepo.create({
        eventType: input.eventType,
        severity: input.severity ?? SecurityLogSeverity.INFO,
        userId: input.userId ?? null,
        actorEmail: input.actorEmail ?? null,
        targetCode: input.targetCode ?? null,
        ipAddress: input.ipAddress ?? null,
        detail: input.detail,
      });
      await this.logRepo.save(entry);
    } catch {
      // Non-blocking: audit logging must never break business flows
    }
  }

  getLogs(query: GetSecurityLogsQueryDto) {
    const qb = this.logRepo.createQueryBuilder('log');

    if (query.eventType) {
      qb.andWhere('log.eventType = :eventType', {
        eventType: query.eventType,
      });
    }

    if (query.severity) {
      qb.andWhere('log.severity = :severity', { severity: query.severity });
    }

    if (query.search) {
      qb.andWhere(
        '(log.detail LIKE :searchPattern OR log.actorEmail LIKE :searchPattern OR log.targetCode LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    return paginateQuery(
      qb,
      query,
      SECURITY_LOG_SORT_COLUMNS,
      'log.createdAt',
      'DESC',
    );
  }
}
