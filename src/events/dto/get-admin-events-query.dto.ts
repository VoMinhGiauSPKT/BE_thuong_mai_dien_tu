import { Transform } from 'class-transformer';
import { IsOptional, IsString } from 'class-validator';
import { trimToUndefined } from '../../common/utils/transform.util.js';
import { GetOrganizerEventsQueryDto } from './get-organizer-events-query.dto.js';

export class GetAdminEventsQueryDto extends GetOrganizerEventsQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  city?: string;
}
