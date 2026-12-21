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
import { EventStatus } from '../enums/event-status.enum.js';

export class GetOrganizerEventsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(parseOptionalStringArray)
  @IsArray()
  @IsEnum(EventStatus, {
    each: true,
    message:
      'status không hợp lệ (PENDING_APPROVAL, PUBLISHED, REJECTED, COMPLETED)',
  })
  status?: EventStatus[];

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId?: number;
}
