import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, In, Repository, type SelectQueryBuilder } from 'typeorm';
import { toLikePattern } from '../../common/utils/query.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventPayout } from '../../payouts/entities/event-payout.entity.js';
import { EventPayoutStatus } from '../../payouts/enums/event-payout-status.enum.js';
import { PAYOUT_DELAY_DAYS } from '../../payouts/payouts.constants.js';
import { Ticket } from '../../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../../tickets/enums/ticket-status.enum.js';
import { COMPLAINT_ELIGIBLE_EVENT_STATUSES } from '../complaints.constants.js';
import {
  isCustomerComplaintMutable,
  serializeComplaintEvent,
  serializeCustomerComplaint,
  type UsedTicketTierSummary,
} from '../complaints.serializer.js';
import { ComplaintTicketTier } from '../entities/complaint-ticket-tier.entity.js';
import { EventComplaint } from '../entities/event-complaint.entity.js';

export interface UsedEventAttendance {
  eventId: number;
  event: Event;
  usedTicketsCount: number;
  lastCheckedInAt: Date | null;
  usedTiers: UsedTicketTierSummary[];
}

export function createComplaintDetailQueryBuilder(
  complaintRepo: Repository<EventComplaint>,
  includeAdminRelations = false,
): SelectQueryBuilder<EventComplaint> {
  const qb = complaintRepo
    .createQueryBuilder('complaint')
    .leftJoin('complaint.event', 'event')
    .addSelect([
      'event.id',
      'event.categoryId',
      'event.organizerId',
      'event.title',
      'event.slug',
      'event.bannerUrl',
      'event.startTime',
      'event.endTime',
      'event.venueName',
      'event.city',
      'event.status',
    ])
    .leftJoin('event.category', 'category')
    .addSelect(['category.id', 'category.name', 'category.slug'])
    .leftJoin('event.organizer', 'organizer')
    .addSelect(
      includeAdminRelations
        ? [
            'organizer.id',
            'organizer.organizationName',
            'organizer.fullName',
            'organizer.email',
            'organizer.phone',
          ]
        : ['organizer.id', 'organizer.organizationName'],
    )
    .leftJoinAndSelect(
      'complaint.complaintTicketTiers',
      'complaintTicketTiers',
    );

  if (includeAdminRelations) {
    qb.leftJoin('complaint.user', 'user')
      .addSelect(['user.id', 'user.fullName', 'user.email', 'user.phone'])
      .leftJoin('complaint.handler', 'handler')
      .addSelect(['handler.id', 'handler.fullName']);
  }

  return qb;
}

export async function getUsedEventAttendanceMap(
  ticketRepo: Repository<Ticket>,
  userId: number,
  options?: { eventIds?: number[]; categoryId?: number; search?: string },
): Promise<Map<number, UsedEventAttendance>> {
  if (options?.eventIds && options.eventIds.length === 0) {
    return new Map();
  }

  const qb = ticketRepo
    .createQueryBuilder('ticket')
    .innerJoin('ticket.event', 'event')
    .addSelect([
      'event.id',
      'event.categoryId',
      'event.organizerId',
      'event.title',
      'event.slug',
      'event.bannerUrl',
      'event.startTime',
      'event.endTime',
      'event.venueName',
      'event.city',
      'event.status',
    ])
    .leftJoin('event.category', 'category')
    .addSelect(['category.id', 'category.name', 'category.slug'])
    .leftJoin('event.organizer', 'organizer')
    .addSelect(['organizer.id', 'organizer.organizationName'])
    .leftJoin('ticket.ticketTier', 'ticketTier')
    .addSelect(['ticketTier.id', 'ticketTier.name'])
    .where('ticket.userId = :userId', { userId })
    .andWhere('ticket.status = :usedStatus', { usedStatus: TicketStatus.USED })
    .andWhere('event.organizerId != :userId', { userId })
    .andWhere('event.status IN (:...eligibleStatuses)', {
      eligibleStatuses: COMPLAINT_ELIGIBLE_EVENT_STATUSES,
    });

  if (options?.eventIds) {
    qb.andWhere('ticket.eventId IN (:...eventIds)', {
      eventIds: options.eventIds,
    });
  }

  if (options?.categoryId !== undefined) {
    qb.andWhere('event.categoryId = :categoryId', {
      categoryId: options.categoryId,
    });
  }

  if (options?.search) {
    qb.andWhere(
      '(event.title LIKE :searchPattern OR event.venueName LIKE :searchPattern OR event.city LIKE :searchPattern)',
      { searchPattern: toLikePattern(options.search) },
    );
  }

  const usedTickets = await qb
    .orderBy('ticket.checkedInAt', 'DESC')
    .addOrderBy('ticket.id', 'ASC')
    .getMany();

  const attendanceMap = new Map<
    number,
    {
      eventId: number;
      event: Event;
      usedTicketsCount: number;
      lastCheckedInAt: Date | null;
      tierMap: Map<number, UsedTicketTierSummary>;
    }
  >();

  for (const ticket of usedTickets) {
    if (!ticket.event) continue;

    let entry = attendanceMap.get(ticket.eventId);
    if (!entry) {
      entry = {
        eventId: ticket.eventId,
        event: ticket.event,
        usedTicketsCount: 0,
        lastCheckedInAt: ticket.checkedInAt ?? null,
        tierMap: new Map<number, UsedTicketTierSummary>(),
      };
      attendanceMap.set(ticket.eventId, entry);
    }

    entry.usedTicketsCount += 1;
    if (
      ticket.checkedInAt &&
      (!entry.lastCheckedInAt ||
        ticket.checkedInAt.getTime() > entry.lastCheckedInAt.getTime())
    ) {
      entry.lastCheckedInAt = ticket.checkedInAt;
    }

    const tierName =
      ticket.ticketTier?.name ?? `Hạng vé #${ticket.ticketTierId}`;
    const existingTier = entry.tierMap.get(ticket.ticketTierId);
    if (existingTier) {
      existingTier.count += 1;
    } else {
      entry.tierMap.set(ticket.ticketTierId, {
        id: ticket.ticketTierId,
        name: tierName,
        count: 1,
      });
    }
  }

  const result = new Map<number, UsedEventAttendance>();
  for (const [eventId, entry] of attendanceMap.entries()) {
    result.set(eventId, {
      eventId,
      event: entry.event,
      usedTicketsCount: entry.usedTicketsCount,
      lastCheckedInAt: entry.lastCheckedInAt,
      usedTiers: Array.from(entry.tierMap.values()),
    });
  }

  return result;
}

export function resolveSelectedTierSnapshots(
  usedTiers: UsedTicketTierSummary[],
  selectedTierIds?: number[],
): Array<{ ticketTierId: number; tierNameSnapshot: string }> {
  if (!selectedTierIds || selectedTierIds.length === 0) {
    return usedTiers.map((tier) => ({
      ticketTierId: tier.id,
      tierNameSnapshot: tier.name,
    }));
  }

  const tierById = new Map(usedTiers.map((tier) => [tier.id, tier.name]));
  const resolved: Array<{ ticketTierId: number; tierNameSnapshot: string }> =
    [];
  const seenIds = new Set<number>();

  for (const tierId of selectedTierIds) {
    const tierName = tierById.get(tierId);
    if (!tierName) {
      throw new BadRequestException(
        'Hạng vé được chọn không hợp lệ hoặc chưa được check-in cho sự kiện này',
      );
    }
    if (!seenIds.has(tierId)) {
      seenIds.add(tierId);
      resolved.push({
        ticketTierId: tierId,
        tierNameSnapshot: tierName,
      });
    }
  }

  return resolved;
}

export async function assertUserEligibleForEventComplaint(
  eventRepo: Repository<Event>,
  ticketRepo: Repository<Ticket>,
  userId: number,
  eventId: number,
) {
  const event = await eventRepo.findOne({
    where: { id: eventId },
    relations: { organizer: true, category: true },
    select: {
      id: true,
      categoryId: true,
      organizerId: true,
      title: true,
      slug: true,
      bannerUrl: true,
      startTime: true,
      endTime: true,
      venueName: true,
      city: true,
      status: true,
      organizer: {
        id: true,
        organizationName: true,
      },
      category: {
        id: true,
        name: true,
        slug: true,
      },
    },
  });

  if (!event) {
    throw new NotFoundException('Không tìm thấy sự kiện');
  }

  if (event.organizerId === userId) {
    throw new ForbiddenException(
      'Nhà tổ chức không thể tự khiếu nại sự kiện của chính mình',
    );
  }

  if (
    !COMPLAINT_ELIGIBLE_EVENT_STATUSES.includes(
      event.status as (typeof COMPLAINT_ELIGIBLE_EVENT_STATUSES)[number],
    )
  ) {
    throw new BadRequestException(
      'Sự kiện này hiện chưa đủ điều kiện để gửi khiếu nại',
    );
  }

  const attendanceMap = await getUsedEventAttendanceMap(ticketRepo, userId, {
    eventIds: [eventId],
  });
  const attendance = attendanceMap.get(eventId);

  if (!attendance || attendance.usedTiers.length === 0) {
    throw new ForbiddenException(
      'Bạn cần có vé đã check-in (USED) tại sự kiện này mới có thể gửi khiếu nại',
    );
  }

  return { event, attendance };
}

const MS_PER_DAY = 86_400_000;

export interface ComplaintWindowInfo {
  canSubmitComplaint: boolean;
  complaintDeadline: Date;
  complaintBlockReason: string | null;
}

export async function getPaidOutEventIds(
  payoutRepo: Repository<EventPayout>,
  eventIds: number[],
): Promise<Set<number>> {
  if (eventIds.length === 0) {
    return new Set();
  }
  const rows = await payoutRepo.find({
    where: {
      eventId: In(eventIds),
      status: EventPayoutStatus.COMPLETED,
    },
    select: { eventId: true },
  });
  return new Set(rows.map((row) => row.eventId));
}

export function computeComplaintWindow(
  event: Event,
  isPaidOut: boolean,
  nowMs = Date.now(),
): ComplaintWindowInfo {
  const endMs = new Date(event.endTime).getTime();
  const complaintDeadline = new Date(endMs + PAYOUT_DELAY_DAYS * MS_PER_DAY);

  if (isPaidOut) {
    return {
      canSubmitComplaint: false,
      complaintDeadline,
      complaintBlockReason:
        'Sự kiện đã hoàn tất đối soát và giải ngân. Vui lòng liên hệ trực tiếp Nhà tổ chức hoặc bộ phận hỗ trợ DGT Events nếu cần trợ giúp.',
    };
  }

  if (nowMs > complaintDeadline.getTime()) {
    return {
      canSubmitComplaint: false,
      complaintDeadline,
      complaintBlockReason: `Đã quá thời hạn khiếu nại (${PAYOUT_DELAY_DAYS} ngày kể từ khi sự kiện kết thúc, hạn chót ${complaintDeadline.toLocaleDateString('vi-VN')}).`,
    };
  }

  return {
    canSubmitComplaint: true,
    complaintDeadline,
    complaintBlockReason: null,
  };
}

export async function assertEventComplaintWindowOpen(
  payoutRepo: Repository<EventPayout>,
  event: Event,
): Promise<ComplaintWindowInfo> {
  const paidOutIds = await getPaidOutEventIds(payoutRepo, [event.id]);
  const info = computeComplaintWindow(event, paidOutIds.has(event.id));
  if (!info.canSubmitComplaint && info.complaintBlockReason) {
    throw new BadRequestException(info.complaintBlockReason);
  }
  return info;
}

export function toCustomerComplaintEventItem(
  attendance: UsedEventAttendance,
  complaint?: EventComplaint | null,
  windowInfo?: ComplaintWindowInfo,
) {
  return {
    eventId: attendance.eventId,
    event: serializeComplaintEvent(attendance.event),
    usedTicketsCount: attendance.usedTicketsCount,
    lastCheckedInAt: attendance.lastCheckedInAt,
    usedTiers: attendance.usedTiers,
    hasComplaint: Boolean(complaint),
    complaint: complaint ? serializeCustomerComplaint(complaint) : null,
    canSubmitComplaint: windowInfo?.canSubmitComplaint ?? true,
    complaintDeadline: windowInfo?.complaintDeadline ?? null,
    complaintBlockReason: windowInfo?.complaintBlockReason ?? null,
  };
}

export async function saveComplaintTierSnapshots(
  manager: EntityManager,
  complaintId: number,
  snapshots: Array<{ ticketTierId: number; tierNameSnapshot: string }>,
): Promise<ComplaintTicketTier[]> {
  const tierEntities = snapshots.map((item) =>
    manager.create(ComplaintTicketTier, {
      complaintId,
      ticketTierId: item.ticketTierId,
      tierNameSnapshot: item.tierNameSnapshot,
    }),
  );
  return manager.save(ComplaintTicketTier, tierEntities);
}

export function assertComplaintMutableByCustomer(
  complaint: EventComplaint,
  actionLabel: string,
) {
  if (!isCustomerComplaintMutable(complaint)) {
    throw new ForbiddenException(
      `Khiếu nại đã có phản hồi hoặc đang được xử lý nên không thể ${actionLabel}`,
    );
  }
}
