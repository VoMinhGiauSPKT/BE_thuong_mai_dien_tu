import { Transform } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { parseOptionalNumber } from '../../common/utils/transform.util.js';

export class GetAvailableVouchersQueryDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;
}
