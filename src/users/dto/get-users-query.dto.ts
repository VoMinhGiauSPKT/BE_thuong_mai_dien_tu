import { Transform } from 'class-transformer';
import {
    IsArray,
    IsBoolean,
    IsEnum,
    IsOptional,
    IsString,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { UserRole } from '../../common/enums/user-role.enum.js';
import {
    parseOptionalBoolean,
    parseOptionalStringArray,
    trimToUndefined,
} from '../../common/utils/transform.util.js';
import { OrganizerStatus } from '../user.entity.js';

export class GetUsersQueryDto extends PaginationQueryDto {
    @IsOptional()
    @Transform(trimToUndefined)
    @IsString()
    fullName?: string;

    @IsOptional()
    @Transform(trimToUndefined)
    @IsString()
    email?: string;

    @IsOptional()
    @Transform(trimToUndefined)
    @IsString()
    phone?: string;

    @IsOptional()
    @Transform(trimToUndefined)
    @IsString()
    organizationName?: string;

    @IsOptional()
    @Transform(parseOptionalStringArray)
    @IsArray()
    @IsEnum(UserRole, {
        each: true,
        message: 'role không hợp lệ (ADMIN, ORGANIZER, STAFF, CUSTOMER)',
    })
    role?: UserRole[];

    @IsOptional()
    @Transform(parseOptionalStringArray)
    @IsArray()
    @IsEnum(OrganizerStatus, {
        each: true,
        message:
            'organizerStatus không hợp lệ (NONE, PENDING, APPROVED, REJECTED)',
    })
    organizerStatus?: OrganizerStatus[];

    @IsOptional()
    @Transform(parseOptionalBoolean)
    @IsBoolean({ message: 'isActive phải là true hoặc false' })
    isActive?: boolean;
}
