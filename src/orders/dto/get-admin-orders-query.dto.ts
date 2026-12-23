import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';
import { parseOptionalNumber } from '../../common/utils/transform.util.js';
import { GetOrdersQueryDto } from './get-orders-query.dto.js';

export class GetAdminOrdersQueryDto extends GetOrdersQueryDto {
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId?: number;
}
