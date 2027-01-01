import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { parseOptionalNumber } from '../../common/utils/transform.util.js';

export class GetEventTrackingQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'days phải là số nguyên' })
  @Min(1, { message: 'days tối thiểu là 1' })
  @Max(3650, { message: 'days tối đa là 3650' })
  days?: number;
}
