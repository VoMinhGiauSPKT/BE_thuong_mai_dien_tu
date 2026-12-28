import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { VoucherCodeStatus } from '../enums/voucher-code-status.enum.js';

export class PreviewVoucherDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;

  @Transform(parseOptionalNumber)
  @IsNumber({}, { message: 'subtotalAmount phải là số' })
  @Min(1, { message: 'subtotalAmount phải lớn hơn 0' })
  subtotalAmount: number;

  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim().toUpperCase();
    return trimmed === '' ? undefined : trimmed;
  })
  @IsString({ message: 'voucherCode phải là chuỗi' })
  @MaxLength(64, { message: 'Mã giảm giá tối đa 64 ký tự' })
  voucherCode?: string;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'voucherId phải là số nguyên' })
  @Min(1, { message: 'voucherId không hợp lệ' })
  voucherId?: number;
}

export class GetAvailableVouchersQueryDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;
}

export class GetVoucherCodesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(VoucherCodeStatus, { message: 'status không hợp lệ' })
  status?: VoucherCodeStatus;
}
