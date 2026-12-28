import { Transform } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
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
  trimString,
} from '../../common/utils/transform.util.js';
import { VoucherDiscountType } from '../enums/voucher-discount-type.enum.js';
import { VoucherVisibility } from '../enums/voucher-visibility.enum.js';
import {
  MAX_CODES_PER_VOUCHER,
  MAX_PLATFORM_DISCOUNT_PERCENT,
  VOUCHER_CODE_REGEX,
} from '../vouchers.constants.js';

export class CreateVoucherBaseDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString({ message: 'Mã / tiền tố voucher phải là chuỗi' })
  @IsNotEmpty({ message: 'Mã / tiền tố voucher không được để trống' })
  @Matches(VOUCHER_CODE_REGEX, {
    message:
      'Mã / tiền tố chỉ gồm chữ hoa, số, dấu gạch ngang (-) hoặc gạch dưới (_), dài 3–40 ký tự',
  })
  code: string;

  @Transform(trimString)
  @IsString({ message: 'Tên chương trình phải là chuỗi' })
  @IsNotEmpty({ message: 'Tên chương trình không được để trống' })
  @MaxLength(255, { message: 'Tên chương trình tối đa 255 ký tự' })
  name: string;

  @IsEnum(VoucherDiscountType, { message: 'Loại giảm giá không hợp lệ' })
  discountType: VoucherDiscountType;

  @Transform(parseOptionalNumber)
  @IsNumber({}, { message: 'Giá trị giảm phải là số' })
  @Min(1, { message: 'Giá trị giảm phải lớn hơn 0' })
  discountValue: number;

  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsNumber({}, { message: 'Mức giảm tối đa phải là số' })
  @Min(1000, { message: 'Mức giảm tối đa phải từ 1.000 ₫ trở lên' })
  maxDiscountAmount?: number | null;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsNumber({}, { message: 'Giá trị đơn tối thiểu phải là số' })
  @Min(0, { message: 'Giá trị đơn tối thiểu không được âm' })
  minOrderAmount?: number = 0;

  @Transform(parseOptionalNumber)
  @IsInt({ message: 'Số lượng mã phát hành phải là số nguyên' })
  @Min(1, { message: 'Số lượng mã phát hành phải lớn hơn 0' })
  @Max(MAX_CODES_PER_VOUCHER, {
    message: `Số lượng mã phát hành tối đa ${MAX_CODES_PER_VOUCHER} mã mỗi đợt`,
  })
  usageLimit: number;

  @IsOptional()
  @IsEnum(VoucherVisibility, { message: 'Chế độ hiển thị không hợp lệ' })
  visibility?: VoucherVisibility = VoucherVisibility.PUBLIC;

  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian bắt đầu không hợp lệ' })
  startAt: Date;

  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian kết thúc không hợp lệ' })
  endAt: Date;

  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number | null;
}

export class CreateOrganizerVoucherDto extends CreateVoucherBaseDto {}

export class CreatePlatformVoucherDto extends CreateVoucherBaseDto {
  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId?: number | null;

  static readonly MAX_PERCENT = MAX_PLATFORM_DISCOUNT_PERCENT;
}
