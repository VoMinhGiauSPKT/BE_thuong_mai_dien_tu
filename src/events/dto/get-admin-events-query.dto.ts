import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { trimToUndefined } from '../../common/utils/transform.util.js';
import { EVENT_PHASES, type EventPhase } from '../events.constants.js';
import { GetOrganizerEventsQueryDto } from './get-organizer-events-query.dto.js';

export class GetAdminEventsQueryDto extends GetOrganizerEventsQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  city?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsIn(EVENT_PHASES, {
    message: 'phase chỉ hỗ trợ UPCOMING, ONGOING, ENDED hoặc PAYOUT_READY',
  })
  phase?: EventPhase;
}
