import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { ALLOWED_DASHBOARD_DAYS } from '../dashboard.constants.js';

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class BaseDashboardQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsIn(ALLOWED_DASHBOARD_DAYS, {
    message: 'days chỉ hỗ trợ 7, 30 hoặc 90',
  })
  days?: number;

  @IsOptional()
  @Transform(trimToUndefined)
  @Matches(DATE_ONLY_REGEX, { message: 'from phải có định dạng YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @Matches(DATE_ONLY_REGEX, { message: 'to phải có định dạng YYYY-MM-DD' })
  to?: string;
}

export class GetAdminDashboardQueryDto extends BaseDashboardQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId?: number;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  city?: string;
}

export class GetOrganizerDashboardQueryDto extends BaseDashboardQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number;
}
