import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import { COMPLAINT_SORT_COLUMNS } from '../complaints.constants.js';
import { serializeAdminComplaint } from '../complaints.serializer.js';
import { AdminHandleComplaintDto } from '../dto/admin-handle-complaint.dto.js';
import { GetAdminComplaintsQueryDto } from '../dto/get-admin-complaints-query.dto.js';
import { EventComplaint } from '../entities/event-complaint.entity.js';
import { ComplaintStatus } from '../enums/complaint-status.enum.js';
import { createComplaintDetailQueryBuilder } from './complaint-query.helper.js';

export interface ComplaintSummary {
  totalComplaints: number;
  pendingCount: number;
  processingCount: number;
  resolvedCount: number;
}

async function getAdminSummary(
  complaintRepo: Repository<EventComplaint>,
): Promise<ComplaintSummary> {
  const qb = complaintRepo
    .createQueryBuilder('complaint')
    .select('COUNT(complaint.id)', 'totalComplaints')
    .addSelect(
      'SUM(CASE WHEN complaint.status = :pendingStatus THEN 1 ELSE 0 END)',
      'pendingCount',
    )
    .addSelect(
      'SUM(CASE WHEN complaint.status = :processingStatus THEN 1 ELSE 0 END)',
      'processingCount',
    )
    .addSelect(
      'SUM(CASE WHEN complaint.status = :resolvedStatus THEN 1 ELSE 0 END)',
      'resolvedCount',
    )
    .setParameters({
      pendingStatus: ComplaintStatus.PENDING,
      processingStatus: ComplaintStatus.PROCESSING,
      resolvedStatus: ComplaintStatus.RESOLVED,
    });

  const row = await qb.getRawOne<{
    totalComplaints?: string;
    pendingCount?: string | null;
    processingCount?: string | null;
    resolvedCount?: string | null;
  }>();

  return {
    totalComplaints: Number(row?.totalComplaints ?? 0),
    pendingCount: Number(row?.pendingCount ?? 0),
    processingCount: Number(row?.processingCount ?? 0),
    resolvedCount: Number(row?.resolvedCount ?? 0),
  };
}

export async function handleGetAdminComplaints(
  complaintRepo: Repository<EventComplaint>,
  query: GetAdminComplaintsQueryDto,
) {
  const qb = createComplaintDetailQueryBuilder(complaintRepo, true);

  if (query.status?.length) {
    qb.andWhere('complaint.status IN (:...statuses)', {
      statuses: query.status,
    });
  }

  if (query.eventId !== undefined) {
    qb.andWhere('complaint.eventId = :eventId', { eventId: query.eventId });
  }

  if (query.organizerId !== undefined) {
    qb.andWhere('event.organizerId = :organizerId', {
      organizerId: query.organizerId,
    });
  }

  if (query.search) {
    qb.andWhere(
      '(complaint.title LIKE :searchPattern OR complaint.content LIKE :searchPattern OR event.title LIKE :searchPattern OR user.fullName LIKE :searchPattern OR user.email LIKE :searchPattern OR organizer.organizationName LIKE :searchPattern)',
      { searchPattern: toLikePattern(query.search) },
    );
  }

  const [result, summary] = await Promise.all([
    paginateQuery(
      qb,
      query,
      COMPLAINT_SORT_COLUMNS,
      'complaint.createdAt',
      'DESC',
    ),
    getAdminSummary(complaintRepo),
  ]);

  return {
    summary,
    data: result.data.map(serializeAdminComplaint),
    meta: result.meta,
  };
}

export async function handleGetAdminComplaintById(
  complaintRepo: Repository<EventComplaint>,
  complaintId: number,
) {
  const complaint = await createComplaintDetailQueryBuilder(complaintRepo, true)
    .where('complaint.id = :complaintId', { complaintId })
    .getOne();

  if (!complaint) {
    throw new NotFoundException('Không tìm thấy khiếu nại');
  }

  return serializeAdminComplaint(complaint);
}

export async function handleResolveOrReceiveComplaint(
  complaintRepo: Repository<EventComplaint>,
  complaintId: number,
  adminId: number,
  dto: AdminHandleComplaintDto,
) {
  const existing = await complaintRepo.findOne({
    where: { id: complaintId },
  });
  if (!existing) {
    throw new NotFoundException('Không tìm thấy khiếu nại');
  }

  if (existing.status === ComplaintStatus.RESOLVED) {
    throw new BadRequestException(
      'Khiếu nại này đã hoàn thành xử lý nên không thể chỉnh sửa',
    );
  }

  const nextAdminReply =
    dto.adminReply !== undefined ? dto.adminReply : existing.adminReply;

  if (
    dto.status === ComplaintStatus.PROCESSING &&
    existing.status !== ComplaintStatus.PENDING
  ) {
    throw new BadRequestException(
      'Khiếu nại này đã được tiếp nhận xử lý trước đó',
    );
  }

  if (dto.status === ComplaintStatus.RESOLVED && !nextAdminReply) {
    throw new BadRequestException(
      'Vui lòng nhập nội dung phản hồi kết quả khi hoàn thành xử lý khiếu nại',
    );
  }

  const now = new Date();
  const wasProcessing = existing.status === ComplaintStatus.PROCESSING;
  const previousAdminReply = existing.adminReply;
  const previousAdminRepliedAt = existing.adminRepliedAt;

  if (dto.status === ComplaintStatus.PROCESSING) {
    if (dto.adminReply !== undefined) {
      existing.intakeReply = dto.adminReply;
      existing.intakeRepliedAt = dto.adminReply ? now : null;
    }
  } else if (
    dto.status === ComplaintStatus.RESOLVED &&
    !existing.intakeReply &&
    wasProcessing &&
    previousAdminReply
  ) {
    existing.intakeReply = previousAdminReply;
    existing.intakeRepliedAt = previousAdminRepliedAt;
  }

  existing.status = dto.status;
  existing.handledBy = adminId;
  existing.handledAt = now;

  if (dto.adminReply !== undefined) {
    existing.adminReply = dto.adminReply;
    existing.adminRepliedAt = dto.adminReply ? now : null;
  }

  await complaintRepo.save(existing);

  const reloaded = await createComplaintDetailQueryBuilder(complaintRepo, true)
    .where('complaint.id = :complaintId', { complaintId })
    .getOneOrFail();

  return {
    message:
      dto.status === ComplaintStatus.RESOLVED
        ? 'Đã chốt xử lý khiếu nại thành công'
        : 'Đã xác nhận tiếp nhận xử lý khiếu nại',
    complaint: serializeAdminComplaint(reloaded),
  };
}
