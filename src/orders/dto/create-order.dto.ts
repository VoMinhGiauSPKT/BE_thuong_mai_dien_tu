import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  parseOptionalNumber,
  trimToUndefined,
  trimUpperToUndefined,
} from '../../common/utils/transform.util.js';
import { MAX_ORDER_ITEMS, MAX_TICKETS_PER_ITEM } from '../orders.constants.js';

export class CreateOrderItemDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'ticketTierId phải là số nguyên' })
  @Min(1, { message: 'ticketTierId không hợp lệ' })
  ticketTierId: number;

  @Transform(parseOptionalNumber)
  @IsInt({ message: 'Số lượng vé phải là số nguyên' })
  @Min(1, { message: 'Số lượng vé phải lớn hơn 0' })
  @Max(MAX_TICKETS_PER_ITEM, {
    message: `Mỗi vùng vé tối đa ${MAX_TICKETS_PER_ITEM} vé mỗi đơn`,
  })
  quantity: number;
}

export class CreateOrderDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;

  @IsArray({ message: 'Danh sách vé phải là mảng' })
  @ArrayMinSize(1, { message: 'Vui lòng chọn ít nhất 1 vùng vé' })
  @ArrayMaxSize(MAX_ORDER_ITEMS, {
    message: `Mỗi đơn hàng tối đa ${MAX_ORDER_ITEMS} vùng vé`,
  })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];

  @IsOptional()
  @Transform(trimUpperToUndefined)
  @IsString({ message: 'voucherCode phải là chuỗi' })
  @MaxLength(64, { message: 'Mã giảm giá tối đa 64 ký tự' })
  voucherCode?: string;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'voucherId phải là số nguyên' })
  @Min(1, { message: 'voucherId không hợp lệ' })
  voucherId?: number;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  utmSource?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  utmMedium?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(150)
  utmCampaign?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(500)
  referrer?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(80)
  sessionKey?: string;
}
