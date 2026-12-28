import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { trimString } from '../../common/utils/transform.util.js';
import {
  MAX_COMPLAINT_CONTENT_LENGTH,
  MAX_COMPLAINT_TITLE_LENGTH,
  MIN_COMPLAINT_CONTENT_LENGTH,
  MIN_COMPLAINT_TITLE_LENGTH,
} from '../complaints.constants.js';
import { ComplaintOptionalFieldsDto } from './create-complaint.dto.js';

export class UpdateComplaintDto extends ComplaintOptionalFieldsDto {
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Tiêu đề khiếu nại phải là chuỗi ký tự' })
  @MinLength(MIN_COMPLAINT_TITLE_LENGTH, {
    message: `Tiêu đề khiếu nại tối thiểu ${MIN_COMPLAINT_TITLE_LENGTH} ký tự`,
  })
  @MaxLength(MAX_COMPLAINT_TITLE_LENGTH, {
    message: `Tiêu đề khiếu nại tối đa ${MAX_COMPLAINT_TITLE_LENGTH} ký tự`,
  })
  title?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Nội dung khiếu nại phải là chuỗi ký tự' })
  @MinLength(MIN_COMPLAINT_CONTENT_LENGTH, {
    message: `Nội dung khiếu nại tối thiểu ${MIN_COMPLAINT_CONTENT_LENGTH} ký tự`,
  })
  @MaxLength(MAX_COMPLAINT_CONTENT_LENGTH, {
    message: `Nội dung khiếu nại tối đa ${MAX_COMPLAINT_CONTENT_LENGTH} ký tự`,
  })
  content?: string;
}
