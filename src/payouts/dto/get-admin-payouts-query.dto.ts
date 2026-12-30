import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/transform.util.js';
import { PAYOUT_TABS, type PayoutTab } from '../payouts.constants.js';

export class GetAdminPayoutsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsIn(PAYOUT_TABS, {
    message: 'tab chỉ hỗ trợ NOT_DUE, DUE hoặc PAID',
  })
  tab?: PayoutTab;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;
}
