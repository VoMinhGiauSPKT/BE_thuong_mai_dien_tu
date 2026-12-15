import {
    IsEmail,
    IsNotEmpty,
    IsOptional,
    IsString,
    MinLength,
} from 'class-validator';

export class CreateStaffDto {
    @IsString()
    @IsNotEmpty({ message: 'Họ tên nhân viên không được để trống' })
    fullName: string;

    @IsEmail({}, { message: 'Email không đúng định dạng' })
    email: string;

    @IsString()
    @MinLength(6, { message: 'Mật khẩu phải có ít nhất 6 ký tự' })
    password: string;

    @IsOptional()
    @IsString()
    phone?: string;
}