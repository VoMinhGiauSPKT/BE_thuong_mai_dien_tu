import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/transform.util.js';

export const PUBLIC_EVENT_PHASES = [
  'ALL',
  'UPCOMING',
  'ONGOING',
  'ENDED',
] as const;
export type PublicEventPhase = (typeof PUBLIC_EVENT_PHASES)[number];

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

  @IsOptional()
  @Transform(trimToUndefined)
  @IsIn(PUBLIC_EVENT_PHASES, {
    message: 'Trạng thái thời gian sự kiện không hợp lệ',
  })
  phase?: PublicEventPhase;

  @IsOptional()
  @Transform(trimToUndefined)
  @Matches(DATE_ONLY_REGEX, {
    message: 'Ngày bắt đầu phải theo định dạng YYYY-MM-DD',
  })
  from?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @Matches(DATE_ONLY_REGEX, {
    message: 'Ngày kết thúc phải theo định dạng YYYY-MM-DD',
  })
  to?: string;
}
