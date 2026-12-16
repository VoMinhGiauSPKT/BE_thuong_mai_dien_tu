import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestOrganizerDto {
    @IsString()
    @IsNotEmpty({ message: 'Tên đơn vị tổ chức không được để trống' })
    @MaxLength(200)
    organizationName: string;

    @IsOptional()
    @IsString()
    @MaxLength(3000, { message: 'Giới thiệu / Fanpage tối đa 3000 ký tự' })
    organizationBio?: string;
}
