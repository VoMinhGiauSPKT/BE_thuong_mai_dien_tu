import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';

export class TrackVisitDto {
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
  @MaxLength(255)
  landingPath?: string;

  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(80)
  sessionKey?: string;
}
