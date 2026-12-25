import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
} from 'class-validator';
import { parseOptionalNumber } from '../../common/utils/transform.util.js';

export class PreviewVoucherDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;

  @Transform(parseOptionalNumber)
  @IsNumber({}, { message: 'subtotalAmount phải là số' })
  @Min(1, { message: 'subtotalAmount phải lớn hơn 0' })
  subtotalAmount: number;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString({ message: 'voucherCode phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập mã giảm giá' })
  voucherCode: string;
}

export class GetAvailableVouchersQueryDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;
}
