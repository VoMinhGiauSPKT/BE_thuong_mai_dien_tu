import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../utils/transform.util.js';

export class PaginationQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'page phải là số nguyên' })
  @Min(1, { message: 'page phải lớn hơn hoặc bằng 1' })
  page: number = 1;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'perPage phải là số nguyên' })
  @Min(1, { message: 'perPage phải lớn hơn hoặc bằng 1' })
  @Max(100, { message: 'perPage tối đa là 100' })
  perPage: number = 10;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  sort?: string;
}
