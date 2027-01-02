import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/transform.util.js';

export class SearchStaffReportOrdersQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'ticketTierId phải là số nguyên' })
  @Min(1, { message: 'ticketTierId không hợp lệ' })
  ticketTierId?: number;
}
