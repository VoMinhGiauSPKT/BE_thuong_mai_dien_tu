import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';
import {
  parseOptionalNumber,
  trimString,
} from '../../common/utils/transform.util.js';

export class ScanTicketDto {
  @Transform(parseOptionalNumber)
  @IsInt({ message: 'eventId phải là số nguyên' })
  @Min(1, { message: 'eventId không hợp lệ' })
  eventId: number;

  @Transform(trimString)
  @IsString({ message: 'Mã vé phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Vui lòng nhập mã vé' })
  @MaxLength(64, { message: 'Mã vé tối đa 64 ký tự' })
  ticketCode: string;
}
