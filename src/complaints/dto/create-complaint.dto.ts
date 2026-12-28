import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  IMAGE_URL_REGEX,
  MAX_IMAGE_URL_LENGTH,
} from '../../common/constants/validation.constants.js';
import {
  parseOptionalNumber,
  trimString,
  trimToNull,
} from '../../common/utils/transform.util.js';
import {
  MAX_COMPLAINT_CONTENT_LENGTH,
  MAX_COMPLAINT_TITLE_LENGTH,
  MIN_COMPLAINT_CONTENT_LENGTH,
  MIN_COMPLAINT_TITLE_LENGTH,
} from '../complaints.constants.js';
import { ComplaintTarget } from '../enums/complaint-target.enum.js';

export class ComplaintOptionalFieldsDto {
  @IsOptional()
  @IsArray({ message: 'Danh sách hạng vé đã chọn không hợp lệ' })
  @ArrayMinSize(1, {
    message: 'Vui lòng chọn ít nhất 1 hạng vé bạn đã sử dụng',
  })
  @ArrayUnique({ message: 'Danh sách hạng vé không được trùng lặp' })
  @Type(() => Number)
  @IsInt({ each: true, message: 'Mã hạng vé phải là số nguyên' })
  @Min(1, { each: true, message: 'Mã hạng vé không hợp lệ' })
  selectedTierIds?: number[];

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Đường dẫn ảnh minh chứng phải là chuỗi ký tự' })
  @MaxLength(MAX_IMAGE_URL_LENGTH, {
    message: `Đường dẫn ảnh minh chứng tối đa ${MAX_IMAGE_URL_LENGTH} ký tự`,
  })
  @Matches(IMAGE_URL_REGEX, {
    message: 'Đường dẫn ảnh minh chứng phải là URL http(s):// hoặc / hợp lệ',
  })
  imageUrl?: string | null;
}

export class CreateComplaintDto extends ComplaintOptionalFieldsDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;

  @IsEnum(ComplaintTarget, {
    message: 'Đối tượng tiếp nhận khiếu nại chỉ hỗ trợ ORGANIZER hoặc ADMIN',
  })
  target: ComplaintTarget;

  @Transform(trimString)
  @IsString({ message: 'Tiêu đề khiếu nại phải là chuỗi ký tự' })
  @MinLength(MIN_COMPLAINT_TITLE_LENGTH, {
    message: `Tiêu đề khiếu nại tối thiểu ${MIN_COMPLAINT_TITLE_LENGTH} ký tự`,
  })
  @MaxLength(MAX_COMPLAINT_TITLE_LENGTH, {
    message: `Tiêu đề khiếu nại tối đa ${MAX_COMPLAINT_TITLE_LENGTH} ký tự`,
  })
  title: string;

  @Transform(trimString)
  @IsString({ message: 'Nội dung khiếu nại phải là chuỗi ký tự' })
  @MinLength(MIN_COMPLAINT_CONTENT_LENGTH, {
    message: `Nội dung khiếu nại tối thiểu ${MIN_COMPLAINT_CONTENT_LENGTH} ký tự`,
  })
  @MaxLength(MAX_COMPLAINT_CONTENT_LENGTH, {
    message: `Nội dung khiếu nại tối đa ${MAX_COMPLAINT_CONTENT_LENGTH} ký tự`,
  })
  content: string;
}
