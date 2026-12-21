import { Transform, Type } from 'class-transformer';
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
} from 'class-validator';
import {
  parseOptionalNullableNumber,
  parseOptionalNumber,
  trimString,
  trimToNull,
} from '../../common/utils/transform.util.js';
import { MaxWords } from '../../common/validators/max-words.validator.js';
import { MAX_EVENT_DESCRIPTION_WORDS } from '../events.constants.js';

export class UpdateEventDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Tên sự kiện phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Tên sự kiện không được để trống' })
  @MaxLength(255, { message: 'Tên sự kiện tối đa 255 ký tự' })
  title?: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'bannerUrl phải là chuỗi ký tự' })
  @MaxLength(500, { message: 'bannerUrl tối đa 500 ký tự' })
  @Matches(/^(https?:\/\/|\/)/i, {
    message: 'bannerUrl phải bắt đầu bằng http://, https:// hoặc /',
  })
  bannerUrl?: string | null;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Mô tả phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Mô tả không được để trống' })
  @MaxWords(MAX_EVENT_DESCRIPTION_WORDS, {
    message: `Mô tả sự kiện không được vượt quá ${MAX_EVENT_DESCRIPTION_WORDS} từ`,
  })
  description?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Tên địa điểm phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Tên địa điểm không được để trống' })
  @MaxLength(255, { message: 'Tên địa điểm tối đa 255 ký tự' })
  venueName?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Địa chỉ phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Địa chỉ không được để trống' })
  address?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Thành phố phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Thành phố không được để trống' })
  @MaxLength(100, { message: 'Tên thành phố tối đa 100 ký tự' })
  city?: string;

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

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'Thời gian bắt đầu không hợp lệ' })
  startTime?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate({ message: 'Thời gian kết thúc không hợp lệ' })
  endTime?: Date;
}
