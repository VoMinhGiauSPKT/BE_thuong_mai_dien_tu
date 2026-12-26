import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';

export type OrganizerComplaintHandlingFilter =
  | 'pending'
  | 'processing'
  | 'resolved';

export class GetOrganizerComplaintsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  search?: string;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'categoryId phải là số nguyên' })
  @Min(1, { message: 'categoryId không hợp lệ' })
  categoryId?: number;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsIn(['pending', 'processing', 'resolved'], {
    message: 'handlingStatus chỉ hỗ trợ pending, processing hoặc resolved',
  })
  handlingStatus?: OrganizerComplaintHandlingFilter;
}
