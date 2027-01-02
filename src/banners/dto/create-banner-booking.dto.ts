import { Type } from 'class-transformer';
import { IsDateString, IsInt, Max, Min } from 'class-validator';
import { BANNER_SLOT_COUNT } from '../banners.constants.js';

export class CreateBannerBookingDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  eventId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(BANNER_SLOT_COUNT)
  slotNumber: number;

  @IsDateString(
    {},
    { message: 'Ngày bắt đầu hiển thị banner không hợp lệ' },
  )
  startDate: string;
}
