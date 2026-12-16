import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString, ValidateIf } from 'class-validator';
import { trimString } from '../../common/utils/transform.util.js';

export class ApproveOrganizerDto {
    @IsBoolean({ message: 'approved phải là true hoặc false' })
    approved: boolean;

    @ValidateIf((o: ApproveOrganizerDto) => o.approved === false)
    @Transform(trimString)
    @IsString({ message: 'Lý do từ chối phải là chuỗi ký tự' })
    @IsNotEmpty({ message: 'Vui lòng nhập lý do từ chối' })
    rejectionReason?: string;
}
