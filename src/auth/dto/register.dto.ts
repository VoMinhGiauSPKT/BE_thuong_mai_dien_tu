import {
    IsEmail,
    IsEnum,
    IsNotEmpty,
    IsOptional,
    IsString,
    MinLength,
} from 'class-validator';
import { UserRole } from '../../users/user.entity.js';

export class RegisterDto {
    @IsEmail({}, { message: 'Email không đúng định dạng' })
    email: string;

    @IsString()
    @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
    password: string;

    @IsString()
    @IsNotEmpty({ message: 'Họ tên không được để trống' })
    fullName: string;

    @IsOptional()
    @IsString()
    phone?: string;

    // Lưu ý thực tế: ngoài production không cho client tự chọn role ADMIN khi đăng ký public.
    // Ở Chặng 1 mình tạm mở để bạn tự đăng ký test đủ 3 tài khoản (ADMIN, ORGANIZER, CUSTOMER).
    @IsOptional()
    @IsEnum(UserRole, { message: 'Vai trò không hợp lệ' })
    role?: UserRole;
}