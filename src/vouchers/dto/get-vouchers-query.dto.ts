import { Transform } from 'class-transformer';
import { IsArray, IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalNumber,
  parseOptionalStringArray,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from '../enums/voucher-status.enum.js';
import { VoucherVisibility } from '../enums/voucher-visibility.enum.js';

export class GetVouchersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(VoucherIssuerType, { message: 'issuerType không hợp lệ' })
  issuerType?: VoucherIssuerType;

  @IsOptional()
  @Transform(parseOptionalStringArray)
  @IsArray()
  @IsEnum(VoucherStatus, { each: true, message: 'status không hợp lệ' })
  status?: VoucherStatus[];

  @IsOptional()
  @IsEnum(VoucherVisibility, { message: 'visibility không hợp lệ' })
  visibility?: VoucherVisibility;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number;
}
