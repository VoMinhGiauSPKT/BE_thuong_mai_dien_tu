import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestOrganizerDto {
    @IsString()
    @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
    @MaxLength(20)
    phone: string;

    @IsString()
    @IsNotEmpty({ message: 'Tên đơn vị tổ chức không được để trống' })
    @MaxLength(200)
    organizationName: string;

    @IsOptional()
    @IsString()
    organizationBio?: string;
}