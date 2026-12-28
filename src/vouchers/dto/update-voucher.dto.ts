import { Transform } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  parseOptionalDate,
  parseOptionalNullableNumber,
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { VoucherDiscountType } from '../enums/voucher-discount-type.enum.js';
import { VoucherVisibility } from '../enums/voucher-visibility.enum.js';
import {
  MAX_CODES_PER_VOUCHER,
  VOUCHER_CODE_REGEX,
} from '../vouchers.constants.js';

export class UpdateVoucherDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString({ message: 'Mã / tiền tố voucher phải là chuỗi' })
  @Matches(VOUCHER_CODE_REGEX, {
    message:
      'Mã / tiền tố chỉ gồm chữ hoa, số, dấu gạch ngang (-) hoặc gạch dưới (_), dài 3–40 ký tự',
  })
  code?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString({ message: 'Tên chương trình phải là chuỗi' })
  @MaxLength(255, { message: 'Tên chương trình tối đa 255 ký tự' })
  name?: string;

  @IsOptional()
  @IsEnum(VoucherDiscountType, { message: 'Loại giảm giá không hợp lệ' })
  discountType?: VoucherDiscountType;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsNumber({}, { message: 'Giá trị giảm phải là số' })
  @Min(1, { message: 'Giá trị giảm phải lớn hơn 0' })
  discountValue?: number;

  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsNumber({}, { message: 'Mức giảm tối đa phải là số' })
  @Min(1000, { message: 'Mức giảm tối đa phải từ 1.000 ₫ trở lên' })
  maxDiscountAmount?: number | null;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsNumber({}, { message: 'Giá trị đơn tối thiểu phải là số' })
  @Min(0, { message: 'Giá trị đơn tối thiểu không được âm' })
  minOrderAmount?: number;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'Số lượng mã phát hành phải là số nguyên' })
  @Min(1, { message: 'Số lượng mã phát hành phải lớn hơn 0' })
  @Max(MAX_CODES_PER_VOUCHER, {
    message: `Số lượng mã phát hành tối đa ${MAX_CODES_PER_VOUCHER} mã mỗi đợt`,
  })
  usageLimit?: number;

  @IsOptional()
  @IsEnum(VoucherVisibility, { message: 'Chế độ hiển thị không hợp lệ' })
  visibility?: VoucherVisibility;

  @IsOptional()
  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian bắt đầu không hợp lệ' })
  startAt?: Date;

  @IsOptional()
  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian kết thúc không hợp lệ' })
  endAt?: Date;

  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number | null;

  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId?: number | null;
}
