import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { trimToNull } from '../../common/utils/transform.util.js';
import { MAX_ADMIN_REPLY_LENGTH } from '../complaints.constants.js';
import { ComplaintStatus } from '../enums/complaint-status.enum.js';

export type AdminTargetComplaintStatus =
  | ComplaintStatus.PROCESSING
  | ComplaintStatus.RESOLVED;

export class AdminHandleComplaintDto {
  @IsIn([ComplaintStatus.PROCESSING, ComplaintStatus.RESOLVED], {
    message: 'Trạng thái xử lý chỉ hỗ trợ PROCESSING hoặc RESOLVED',
  })
  status: AdminTargetComplaintStatus;

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Nội dung phản hồi của Admin phải là chuỗi ký tự' })
  @MaxLength(MAX_ADMIN_REPLY_LENGTH, {
    message: `Nội dung phản hồi của Admin tối đa ${MAX_ADMIN_REPLY_LENGTH} ký tự`,
  })
  adminReply?: string | null;
}
