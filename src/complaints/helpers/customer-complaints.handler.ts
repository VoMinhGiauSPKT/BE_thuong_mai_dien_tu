import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { isDuplicateEntryError } from '../../common/utils/db-error.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventPayout } from '../../payouts/entities/event-payout.entity.js';
import { Ticket } from '../../tickets/entities/ticket.entity.js';
import { DEFAULT_COMPLAINTS_PER_PAGE } from '../complaints.constants.js';
import { serializeCustomerComplaint } from '../complaints.serializer.js';
import { CreateComplaintDto } from '../dto/create-complaint.dto.js';
import { GetCustomerComplaintsQueryDto } from '../dto/get-customer-complaints-query.dto.js';
import { UpdateComplaintDto } from '../dto/update-complaint.dto.js';
import { ComplaintTicketTier } from '../entities/complaint-ticket-tier.entity.js';
import { EventComplaint } from '../entities/event-complaint.entity.js';
import { ComplaintStatus } from '../enums/complaint-status.enum.js';
import {
  assertComplaintMutableByCustomer,
  assertEventComplaintWindowOpen,
  assertUserEligibleForEventComplaint,
  computeComplaintWindow,
  createComplaintDetailQueryBuilder,
  getPaidOutEventIds,
  getUsedEventAttendanceMap,
  resolveSelectedTierSnapshots,
  saveComplaintTierSnapshots,
  toCustomerComplaintEventItem,
} from './complaint-query.helper.js';

export interface CustomerComplaintsRepos {
  complaintRepo: Repository<EventComplaint>;
  ticketRepo: Repository<Ticket>;
  eventRepo: Repository<Event>;
  payoutRepo: Repository<EventPayout>;
}

export async function handleGetCustomerComplaintEvents(
  repos: CustomerComplaintsRepos,
  userId: number,
  query: GetCustomerComplaintsQueryDto,
) {
  const page = query.page ?? 1;
  const perPage = query.perPage ?? DEFAULT_COMPLAINTS_PER_PAGE;

  const attendanceMap = await getUsedEventAttendanceMap(
    repos.ticketRepo,
    userId,
    {
      categoryId: query.categoryId,
      search: query.search,
    },
  );

  const sortedEvents = Array.from(attendanceMap.values()).sort((a, b) => {
    const aTime =
      a.lastCheckedInAt?.getTime() ?? new Date(a.event.startTime).getTime();
    const bTime =
      b.lastCheckedInAt?.getTime() ?? new Date(b.event.startTime).getTime();
    return bTime - aTime;
  });

  const total = sortedEvents.length;
  const pageCount = Math.max(1, Math.ceil(total / perPage));
  const offset = (page - 1) * perPage;
  const pagedEvents = sortedEvents.slice(offset, offset + perPage);

  const pagedEventIds = pagedEvents.map((item) => item.eventId);
  const [existingComplaints, paidOutEventIds] =
    pagedEventIds.length > 0
      ? await Promise.all([
          createComplaintDetailQueryBuilder(repos.complaintRepo)
            .where('complaint.userId = :userId', { userId })
            .andWhere('complaint.eventId IN (:...eventIds)', {
              eventIds: pagedEventIds,
            })
            .getMany(),
          getPaidOutEventIds(repos.payoutRepo, pagedEventIds),
        ])
      : [[], new Set<number>()];

  const complaintByEventId = new Map(
    existingComplaints.map((item) => [item.eventId, item]),
  );
  const nowMs = Date.now();

  return {
    data: pagedEvents.map((item) =>
      toCustomerComplaintEventItem(
        item,
        complaintByEventId.get(item.eventId),
        computeComplaintWindow(item.event, paidOutEventIds.has(item.eventId), nowMs),
      ),
    ),
    meta: { total, page, perPage, pageCount },
  };
}

export async function handleGetCustomerComplaintByEvent(
  repos: CustomerComplaintsRepos,
  userId: number,
  eventId: number,
) {
  const { event, attendance } = await assertUserEligibleForEventComplaint(
    repos.eventRepo,
    repos.ticketRepo,
    userId,
    eventId,
  );

  const [complaint, paidOutEventIds] = await Promise.all([
    createComplaintDetailQueryBuilder(repos.complaintRepo)
      .where('complaint.userId = :userId', { userId })
      .andWhere('complaint.eventId = :eventId', { eventId })
      .getOne(),
    getPaidOutEventIds(repos.payoutRepo, [eventId]),
  ]);

  return toCustomerComplaintEventItem(
    attendance,
    complaint,
    computeComplaintWindow(event, paidOutEventIds.has(eventId)),
  );
}

export async function handleCreateCustomerComplaint(
  repos: CustomerComplaintsRepos,
  userId: number,
  dto: CreateComplaintDto,
) {
  const { event, attendance } = await assertUserEligibleForEventComplaint(
    repos.eventRepo,
    repos.ticketRepo,
    userId,
    dto.eventId,
  );

  await assertEventComplaintWindowOpen(repos.payoutRepo, event);

  const existing = await repos.complaintRepo.findOne({
    where: { userId, eventId: dto.eventId },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictException('Bạn đã gửi khiếu nại cho sự kiện này rồi');
  }

  const tierSnapshots = resolveSelectedTierSnapshots(
    attendance.usedTiers,
    dto.selectedTierIds,
  );

  try {
    const savedComplaint = await repos.complaintRepo.manager.transaction(
      async (manager) => {
        const complaintEntity = manager.create(EventComplaint, {
          userId,
          eventId: dto.eventId,
          title: dto.title,
          content: dto.content,
          imageUrl: dto.imageUrl ?? null,
          status: ComplaintStatus.PENDING,
        });
        const saved = await manager.save(EventComplaint, complaintEntity);

        saved.complaintTicketTiers = await saveComplaintTierSnapshots(
          manager,
          saved.id,
          tierSnapshots,
        );
        saved.event = event;

        return saved;
      },
    );

    return {
      message: 'Đã gửi khiếu nại thành công',
      complaint: serializeCustomerComplaint(savedComplaint),
    };
  } catch (error) {
    if (isDuplicateEntryError(error)) {
      throw new ConflictException('Bạn đã gửi khiếu nại cho sự kiện này rồi');
    }
    throw error;
  }
}

export async function handleUpdateCustomerComplaint(
  repos: CustomerComplaintsRepos,
  complaintId: number,
  userId: number,
  dto: UpdateComplaintDto,
) {
  const complaint = await createComplaintDetailQueryBuilder(repos.complaintRepo)
    .where('complaint.id = :complaintId', { complaintId })
    .getOne();

  if (!complaint) {
    throw new NotFoundException('Không tìm thấy khiếu nại');
  }

  if (complaint.userId !== userId) {
    throw new ForbiddenException('Bạn không có quyền chỉnh sửa khiếu nại này');
  }

  assertComplaintMutableByCustomer(complaint, 'chỉnh sửa');

  let nextTierSnapshots:
    | Array<{ ticketTierId: number; tierNameSnapshot: string }>
    | undefined;

  if (dto.selectedTierIds !== undefined) {
    const attendanceMap = await getUsedEventAttendanceMap(
      repos.ticketRepo,
      userId,
      { eventIds: [complaint.eventId] },
    );
    const usedTiers = attendanceMap.get(complaint.eventId)?.usedTiers ?? [];
    nextTierSnapshots = resolveSelectedTierSnapshots(
      usedTiers,
      dto.selectedTierIds,
    );
  }

  const updated = await repos.complaintRepo.manager.transaction(
    async (manager) => {
      if (dto.title !== undefined) complaint.title = dto.title;
      if (dto.content !== undefined) complaint.content = dto.content;
      if (dto.imageUrl !== undefined) complaint.imageUrl = dto.imageUrl;

      const saved = await manager.save(EventComplaint, complaint);

      if (nextTierSnapshots !== undefined) {
        await manager.delete(ComplaintTicketTier, {
          complaintId: complaint.id,
        });
        saved.complaintTicketTiers = await saveComplaintTierSnapshots(
          manager,
          complaint.id,
          nextTierSnapshots,
        );
      }

      return saved;
    },
  );

  return {
    message: 'Đã cập nhật khiếu nại thành công',
    complaint: serializeCustomerComplaint(updated),
  };
}

export async function handleDeleteCustomerComplaint(
  complaintRepo: Repository<EventComplaint>,
  complaintId: number,
  userId: number,
) {
  const complaint = await complaintRepo.findOne({
    where: { id: complaintId },
    select: {
      id: true,
      userId: true,
      status: true,
    },
  });

  if (!complaint) {
    throw new NotFoundException('Không tìm thấy khiếu nại');
  }

  if (complaint.userId !== userId) {
    throw new ForbiddenException('Bạn không có quyền xóa khiếu nại này');
  }

  assertComplaintMutableByCustomer(complaint, 'xóa');
  await complaintRepo.remove(complaint);

  return { message: 'Đã xóa khiếu nại thành công' };
}
