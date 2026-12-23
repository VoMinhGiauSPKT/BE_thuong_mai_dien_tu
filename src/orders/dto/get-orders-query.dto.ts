import { Transform } from 'class-transformer';
import { IsArray, IsEnum, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalStringArray,
  trimToUndefined,
} from '../../common/utils/transform.util.js';
import { OrderStatus } from '../enums/order-status.enum.js';

export class GetOrdersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString({ message: 'Từ khóa tìm kiếm phải là chuỗi ký tự' })
  search?: string;

  @IsOptional()
  @Transform(parseOptionalStringArray)
  @IsArray({ message: 'status phải là danh sách hợp lệ' })
  @IsEnum(OrderStatus, {
    each: true,
    message: 'Trạng thái đơn hàng không hợp lệ',
  })
  status?: OrderStatus[];
}
