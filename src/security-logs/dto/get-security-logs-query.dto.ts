import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/transform.util.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../enums/security-event-type.enum.js';

export class GetSecurityLogsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(SecurityEventType, { message: 'eventType không hợp lệ' })
  eventType?: SecurityEventType;

  @IsOptional()
  @IsEnum(SecurityLogSeverity, { message: 'severity không hợp lệ' })
  severity?: SecurityLogSeverity;
}
