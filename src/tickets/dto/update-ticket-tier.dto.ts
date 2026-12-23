import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  parseOptionalNumber,
  trimString,
} from '../../common/utils/transform.util.js';
import {
  MAX_TICKET_TIER_NAME_LENGTH,
  MAX_TICKET_TIER_PRICE,
  MAX_TICKET_TIER_QUANTITY,
} from '../tickets.constants.js';

export class UpdateTicketTierDto {
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trimString)
  @IsString({ message: 'Tên vùng vé phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Tên vùng vé không được để trống' })
  @MaxLength(MAX_TICKET_TIER_NAME_LENGTH, {
    message: `Tên vùng vé tối đa ${MAX_TICKET_TIER_NAME_LENGTH} ký tự`,
  })
  name?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(parseOptionalNumber)
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Giá vé phải là số hợp lệ (tối đa 2 chữ số thập phân)' },
  )
  @Min(0, { message: 'Giá vé phải lớn hơn hoặc bằng 0' })
  @Max(MAX_TICKET_TIER_PRICE, { message: 'Giá vé vượt quá giới hạn cho phép' })
  price?: number;

  @ValidateIf((_, value) => value !== undefined)
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'Số lượng chỗ phải là số nguyên' })
  @Min(1, { message: 'Số lượng chỗ phải lớn hơn 0' })
  @Max(MAX_TICKET_TIER_QUANTITY, {
    message: `Số lượng chỗ tối đa ${MAX_TICKET_TIER_QUANTITY}`,
  })
  totalQuantity?: number;
}
