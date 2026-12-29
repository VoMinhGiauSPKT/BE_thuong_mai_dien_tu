import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  ValidateNested,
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
import { CreateTicketTierDto } from '../../tickets/dto/create-ticket-tier.dto.js';
import { MAX_TIERS_PER_EVENT } from '../../tickets/tickets.constants.js';
import { MAX_EVENT_DESCRIPTION_WORDS } from '../events.constants.js';

export class CreateEventDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId: number;

  @Transform(trimString)
  @IsString({ message: 'Tên sự kiện phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập tên sự kiện' })
  @MaxLength(255, { message: 'Tên sự kiện tối đa 255 ký tự' })
  title: string;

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

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'seatMapUrl phải là chuỗi ký tự' })
  @MaxLength(MAX_IMAGE_URL_LENGTH, {
    message: `seatMapUrl tối đa ${MAX_IMAGE_URL_LENGTH} ký tự`,
  })
  @Matches(IMAGE_URL_REGEX, {
    message: 'seatMapUrl phải là URL http(s):// hoặc đường dẫn / hợp lệ',
  })
  seatMapUrl?: string | null;

  @Transform(trimString)
  @IsString({ message: 'Mô tả phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập mô tả sự kiện' })
  @MaxWords(MAX_EVENT_DESCRIPTION_WORDS, {
    message: `Mô tả sự kiện không được vượt quá ${MAX_EVENT_DESCRIPTION_WORDS} từ`,
  })
  description: string;

  @Transform(trimString)
  @IsString({ message: 'Tên địa điểm phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập tên địa điểm' })
  @MaxLength(255, { message: 'Tên địa điểm tối đa 255 ký tự' })
  venueName: string;

  @Transform(trimString)
  @IsString({ message: 'Địa chỉ phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập địa chỉ' })
  address: string;

  @Transform(trimString)
  @IsString({ message: 'Thành phố phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập thành phố' })
  @MaxLength(100, { message: 'Tên thành phố tối đa 100 ký tự' })
  city: string;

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

  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian bắt đầu không hợp lệ' })
  startTime: Date;

  @Transform(parseOptionalDate)
  @IsDate({ message: 'Thời gian kết thúc không hợp lệ' })
  endTime: Date;

  @IsOptional()
  @IsArray({ message: 'Danh sách vùng vé phải là mảng' })
  @ArrayMaxSize(MAX_TIERS_PER_EVENT, {
    message: `Mỗi sự kiện tối đa ${MAX_TIERS_PER_EVENT} vùng vé`,
  })
  @ValidateNested({ each: true })
  @Type(() => CreateTicketTierDto)
  ticketTiers?: CreateTicketTierDto[];
}
