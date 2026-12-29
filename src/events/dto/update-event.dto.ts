import { Transform } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  HOTLINE_REGEX,
  IMAGE_URL_REGEX,
  MAX_HOTLINE_LENGTH,
  MAX_IMAGE_URL_LENGTH,
} from '../../common/constants/validation.constants.js';
import {
  parseOptionalDate,
  parseOptionalNullableNumber,
  parseOptionalNumber,
  trimString,
  trimToNull,
} from '../../common/utils/transform.util.js';
import { MaxWords } from '../../common/validators/max-words.validator.js';
import { MAX_EVENT_DESCRIPTION_WORDS } from '../events.constants.js';

export class UpdateEventDto {
  @ValidateIf((_, value) => value !== undefined)
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId?: number;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trimString)
  @IsString({ message: 'Tên sự kiện phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Tên sự kiện không được để trống' })
  @MaxLength(255, { message: 'Tên sự kiện tối đa 255 ký tự' })
  title?: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'bannerUrl phải là chuỗi ký tự' })
  @MaxLength(MAX_IMAGE_URL_LENGTH, {
    message: `bannerUrl tối đa ${MAX_IMAGE_URL_LENGTH} ký tự`,
  })
  @Matches(IMAGE_URL_REGEX, {
    message: 'bannerUrl phải là URL http(s):// hoặc đường dẫn / hợp lệ',
  })
  bannerUrl?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trimString)
  @IsString({ message: 'Mô tả phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Mô tả không được để trống' })
  @MaxWords(MAX_EVENT_DESCRIPTION_WORDS, {
    message: `Mô tả sự kiện không được vượt quá ${MAX_EVENT_DESCRIPTION_WORDS} từ`,
  })
  description?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trimString)
  @IsString({ message: 'Tên địa điểm phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Tên địa điểm không được để trống' })
  @MaxLength(255, { message: 'Tên địa điểm tối đa 255 ký tự' })
  venueName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trimString)
  @IsString({ message: 'Địa chỉ phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Địa chỉ không được để trống' })
  address?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(trimString)
  @IsString({ message: 'Thành phố phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Thành phố không được để trống' })
  @MaxLength(100, { message: 'Tên thành phố tối đa 100 ký tự' })
  city?: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Hotline hỗ trợ phải là chuỗi ký tự' })
  @MaxLength(MAX_HOTLINE_LENGTH, {
    message: `Hotline hỗ trợ tối đa ${MAX_HOTLINE_LENGTH} ký tự`,
  })
  @Matches(HOTLINE_REGEX, {
    message: 'Hotline hỗ trợ không hợp lệ (ví dụ: 0901234567 hoặc 1900 1234)',
  })
  hotline?: string | null;

  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsNumber({}, { message: 'Vĩ độ phải là số hợp lệ' })
  @Min(-90, { message: 'Vĩ độ phải lớn hơn hoặc bằng -90' })
  @Max(90, { message: 'Vĩ độ phải nhỏ hơn hoặc bằng 90' })
  latitude?: number | null;

  @IsOptional()
  @Transform(parseOptionalNullableNumber)
  @IsNumber({}, { message: 'Kinh độ phải là số hợp lệ' })
  @Min(-180, { message: 'Kinh độ phải lớn hơn hoặc bằng -180' })
  @Max(180, { message: 'Kinh độ phải nhỏ hơn hoặc bằng 180' })
  longitude?: number | null;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian bắt đầu không hợp lệ' })
  startTime?: Date;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian kết thúc không hợp lệ' })
  endTime?: Date;
}
