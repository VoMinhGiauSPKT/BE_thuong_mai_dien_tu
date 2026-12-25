import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { trimString } from '../../common/utils/transform.util.js';

export class LockVoucherDto {
  @Transform(trimString)
  @IsString({ message: 'Lý do khóa phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập lý do khóa voucher' })
  @MinLength(5, { message: 'Lý do khóa cần tối thiểu 5 ký tự' })
  @MaxLength(500, { message: 'Lý do khóa tối đa 500 ký tự' })
  reason: string;
}
