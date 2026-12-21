import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trimString, trimToNull } from '../../common/utils/transform.util.js';

export class CreateStaffDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Họ tên nhân viên không được để trống' })
  @MaxLength(150, { message: 'Họ tên nhân viên tối đa 150 ký tự' })
  fullName: string;

  @Transform(trimString)
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @MaxLength(255, { message: 'Email tối đa 255 ký tự' })
  email: string;

  @IsString()
  @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
  @MaxLength(128, { message: 'Mật khẩu tối đa 128 ký tự' })
  password: string;

  @IsOptional()
  @Transform(trimToNull)
  @IsString()
  @MaxLength(20, { message: 'Số điện thoại tối đa 20 ký tự' })
  phone?: string | null;
}
