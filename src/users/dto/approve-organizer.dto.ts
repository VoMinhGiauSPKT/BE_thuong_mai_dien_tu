import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class ApproveOrganizerDto {
    @IsBoolean({ message: 'approved phải là true hoặc false' })
    approved: boolean;

    @IsOptional()
    @IsString()
    rejectionReason?: string;
}