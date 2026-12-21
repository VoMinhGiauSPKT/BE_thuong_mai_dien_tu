import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalBoolean,
  trimToUndefined,
} from '../../common/utils/transform.util.js';

export class GetCategoriesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  name?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  slug?: string;

  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean({ message: 'isActive phải là true hoặc false' })
  isActive?: boolean;
}
