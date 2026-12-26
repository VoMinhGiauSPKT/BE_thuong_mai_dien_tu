import { Transform } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalNumber,
  parseOptionalStringArray,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { ComplaintStatus } from '../enums/complaint-status.enum.js';

export class GetAdminComplaintsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  search?: string;

  @IsOptional()
  @Transform(parseOptionalStringArray)
  @IsArray()
  @IsEnum(ComplaintStatus, {
    each: true,
    message: 'Trạng thái khiếu nại không hợp lệ (PENDING, PROCESSING, RESOLVED)',
  })
  status?: ComplaintStatus[];

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'organizerId phải là số nguyên' })
  @Min(1, { message: 'organizerId không hợp lệ' })
  organizerId?: number;
}
