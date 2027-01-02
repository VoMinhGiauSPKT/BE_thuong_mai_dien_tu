import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsImageUrl } from '../../common/decorators/is-image-url.decorator.js';
import {
  parseOptionalNumber,
  trimString,
} from '../../common/utils/transform.util.js';
import {
  MAX_STAFF_REPORT_NOTE_LENGTH,
  MAX_STAFF_REPORT_ORDERS,
  MIN_STAFF_REPORT_NOTE_LENGTH,
} from '../staff-reports.constants.js';

export class CreateStaffReportDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'Mã sự kiện phải là số nguyên' })
  @Min(1, { message: 'Mã sự kiện không hợp lệ' })
  eventId: number;

  @IsOptional()
  @IsArray({ message: 'Danh sách hóa đơn không hợp lệ' })
  @ArrayUnique({ message: 'Danh sách hóa đơn không được trùng lặp' })
  @ArrayMaxSize(MAX_STAFF_REPORT_ORDERS, {
    message: `Mỗi báo cáo chỉ gắn tối đa ${MAX_STAFF_REPORT_ORDERS} hóa đơn`,
  })
  @Type(() => Number)
  @IsInt({ each: true, message: 'Mã hóa đơn phải là số nguyên' })
  @Min(1, { each: true, message: 'Mã hóa đơn không hợp lệ' })
  orderIds?: number[];

  @Transform(trimString)
  @IsString({ message: 'Ghi chú báo cáo phải là chuỗi ký tự' })
  @MinLength(MIN_STAFF_REPORT_NOTE_LENGTH, {
    message: `Ghi chú báo cáo tối thiểu ${MIN_STAFF_REPORT_NOTE_LENGTH} ký tự`,
  })
  @MaxLength(MAX_STAFF_REPORT_NOTE_LENGTH, {
    message: `Ghi chú báo cáo tối đa ${MAX_STAFF_REPORT_NOTE_LENGTH} ký tự`,
  })
  note: string;

  @IsOptional()
  @IsImageUrl({ label: 'Đường dẫn ảnh minh chứng' })
  imageUrl?: string | null;
}
