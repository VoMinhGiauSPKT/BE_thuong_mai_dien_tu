import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/transform.util.js';

export const BANNER_FILTER_GROUPS = [
  'PENDING_APPROVAL',
  'PENDING_PAYMENT',
  'ACTIVE',
  'HISTORY',
] as const;

export type BannerFilterGroup = (typeof BANNER_FILTER_GROUPS)[number];

export class GetBannerBookingsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsIn(BANNER_FILTER_GROUPS)
  group?: BannerFilterGroup;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;
}
