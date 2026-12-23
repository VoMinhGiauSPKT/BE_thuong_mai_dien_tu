import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { parseOptionalNumber } from '../../common/utils/transform.util.js';
import { ALLOWED_DASHBOARD_DAYS } from '../dashboard.constants.js';

export class GetAdminDashboardQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsIn(ALLOWED_DASHBOARD_DAYS, {
    message: 'days chỉ hỗ trợ 7, 30 hoặc 90',
  })
  days?: number;
}

export class GetOrganizerDashboardQueryDto extends GetAdminDashboardQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number;
}
