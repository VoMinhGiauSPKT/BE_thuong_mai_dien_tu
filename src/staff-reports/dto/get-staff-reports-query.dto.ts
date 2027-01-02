import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { StaffReportStatus } from '../enums/staff-report-status.enum.js';

export class GetStaffReportsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'staffId phải là số nguyên' })
  @Min(1, { message: 'staffId không hợp lệ' })
  staffId?: number;

  @IsOptional()
  @IsEnum(StaffReportStatus, { message: 'Trạng thái báo cáo không hợp lệ' })
  status?: StaffReportStatus;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;
}
