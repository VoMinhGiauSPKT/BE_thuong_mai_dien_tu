import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { TrackingEventName } from '../enums/tracking-event-name.enum.js';

export class TrackEventDto {
  @IsEnum(TrackingEventName, { message: 'eventName không hợp lệ' })
  eventName: TrackingEventName;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt()
  @Min(1)
  eventId?: number;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(255)
  eventSlug?: string;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt()
  @Min(1)
  ticketTierId?: number;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  utmSource?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  utmMedium?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(150)
  utmCampaign?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(500)
  referrer?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(80)
  elementKey?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(80)
  sessionKey?: string;
}
