import { Transform } from 'class-transformer';
import { IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/transform.util.js';

export class GetPublicEventsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  q?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  category?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  city?: string;
}
