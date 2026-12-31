import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/transform.util.js';
import { VoucherCodeStatus } from '../enums/voucher-code-status.enum.js';

export class GetVoucherCodesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(VoucherCodeStatus, { message: 'status không hợp lệ' })
  status?: VoucherCodeStatus;
}
