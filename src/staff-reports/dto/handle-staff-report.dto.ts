import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { trimToNull } from '../../common/utils/transform.util.js';
import { MAX_ORGANIZER_REPORT_NOTE_LENGTH } from '../staff-reports.constants.js';
import { StaffReportStatus } from '../enums/staff-report-status.enum.js';

export type OrganizerTargetReportStatus =
  | StaffReportStatus.IN_PROGRESS
  | StaffReportStatus.RESOLVED;

export class HandleStaffReportDto {
  @IsIn([StaffReportStatus.IN_PROGRESS, StaffReportStatus.RESOLVED], {
    message: 'Trạng thái xử lý chỉ hỗ trợ IN_PROGRESS hoặc RESOLVED',
  })
  status: OrganizerTargetReportStatus;

  @IsOptional()
  @Transform(trimToNull)
  @IsString({ message: 'Ghi chú xử lý của Nhà tổ chức phải là chuỗi ký tự' })
  @MaxLength(MAX_ORGANIZER_REPORT_NOTE_LENGTH, {
    message: `Ghi chú xử lý tối đa ${MAX_ORGANIZER_REPORT_NOTE_LENGTH} ký tự`,
  })
  organizerNote?: string | null;
}
