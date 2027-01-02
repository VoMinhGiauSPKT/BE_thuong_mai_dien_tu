import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { trimString } from '../../common/utils/transform.util.js';

export class ReviewBannerBookingDto {
  @IsBoolean()
  approved: boolean;

  @ValidateIf((dto: ReviewBannerBookingDto) => dto.approved === false)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập lý do từ chối' })
  @MaxLength(1000)
  rejectionReason?: string;
}
