import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, type SelectQueryBuilder } from 'typeorm';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { paginateQuery, toLikePattern } from '../common/utils/query.util.js';
import { Event } from '../events/entities/event.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../tickets/enums/ticket-status.enum.js';
import {
  COMPLAINT_ELIGIBLE_EVENT_STATUSES,
  COMPLAINT_SORT_COLUMNS,
  DEFAULT_COMPLAINTS_PER_PAGE,
} from './complaints.constants.js';
import {
  isCustomerComplaintMutable,
  serializeAdminComplaint,
  serializeComplaintEvent,
  serializeCustomerComplaint,
  serializeOrganizerComplaint,
  type UsedTicketTierSummary,
} from './complaints.serializer.js';
import { AdminHandleComplaintDto } from './dto/admin-handle-complaint.dto.js';
import { CreateComplaintDto } from './dto/create-complaint.dto.js';
import { GetAdminComplaintsQueryDto } from './dto/get-admin-complaints-query.dto.js';
import { GetCustomerComplaintsQueryDto } from './dto/get-customer-complaints-query.dto.js';
import { GetOrganizerComplaintsQueryDto } from './dto/get-organizer-complaints-query.dto.js';
import { OrganizerReplyComplaintDto } from './dto/organizer-reply-complaint.dto.js';
import { UpdateComplaintDto } from './dto/update-complaint.dto.js';
import { ComplaintTicketTier } from './entities/complaint-ticket-tier.entity.js';
import { EventComplaint } from './entities/event-complaint.entity.js';
import { ComplaintStatus } from './enums/complaint-status.enum.js';
import { ComplaintTarget } from './enums/complaint-target.enum.js';

interface UsedEventAttendance {
  eventId: number;
  event: Event;
  usedTicketsCount: number;
  lastCheckedInAt: Date | null;
  usedTiers: UsedTicketTierSummary[];
}

export interface ComplaintSummary {
  totalComplaints: number;
  pendingCount: number;
  processingCount: number;
  resolvedCount: number;
}

@Injectable()
export class ComplaintsService {
  constructor(
    @InjectRepository(EventComplaint)
    private readonly complaintRepo: Repository<EventComplaint>,
    @InjectRepository(ComplaintTicketTier)
    private readonly complaintTierRepo: Repository<ComplaintTicketTier>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
  ) {}

  private createComplaintDetailQueryBuilder(
    includeAdminRelations = false,
  ): SelectQueryBuilder<EventComplaint> {
    const qb = this.complaintRepo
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

  private async getUsedEventAttendanceMap(
    userId: number,
    options?: { eventIds?: number[]; categoryId?: number; search?: string },
  ): Promise<Map<number, UsedEventAttendance>> {
    if (options?.eventIds && options.eventIds.length === 0) {
      return new Map();
    }

    const qb = this.ticketRepo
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

  private resolveSelectedTierSnapshots(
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

  private async assertUserEligibleForEventComplaint(
    userId: number,
    eventId: number,
  ) {
    const event = await this.eventRepo.findOne({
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

    const attendanceMap = await this.getUsedEventAttendanceMap(userId, {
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

  private toCustomerComplaintEventItem(
    attendance: UsedEventAttendance,
    organizerComplaint?: EventComplaint | null,
    adminComplaint?: EventComplaint | null,
  ) {
    return {
      eventId: attendance.eventId,
      event: serializeComplaintEvent(attendance.event),
      usedTicketsCount: attendance.usedTicketsCount,
      lastCheckedInAt: attendance.lastCheckedInAt,
      usedTiers: attendance.usedTiers,
      hasOrganizerComplaint: Boolean(organizerComplaint),
      organizerComplaint: organizerComplaint
        ? serializeCustomerComplaint(organizerComplaint)
        : null,
      hasAdminComplaint: Boolean(adminComplaint),
      adminComplaint: adminComplaint
        ? serializeCustomerComplaint(adminComplaint)
        : null,
    };
  }

  private async saveComplaintTierSnapshots(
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

  private assertComplaintMutableByCustomer(
    complaint: EventComplaint,
    actionLabel: string,
  ) {
    if (!isCustomerComplaintMutable(complaint)) {
      throw new ForbiddenException(
        `Khiếu nại đã có phản hồi hoặc đang được xử lý nên không thể ${actionLabel}`,
      );
    }
  }

  // Customer: lấy danh sách phân trang sự kiện có vé USED (lọc danh mục, tìm kiếm) kèm khiếu nại nếu có
  async getCustomerComplaintEvents(
    userId: number,
    query: GetCustomerComplaintsQueryDto,
  ) {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? DEFAULT_COMPLAINTS_PER_PAGE;

    const attendanceMap = await this.getUsedEventAttendanceMap(userId, {
      categoryId: query.categoryId,
      search: query.search,
    });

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
    const existingComplaints =
      pagedEventIds.length > 0
        ? await this.createComplaintDetailQueryBuilder()
            .where('complaint.userId = :userId', { userId })
            .andWhere('complaint.eventId IN (:...eventIds)', {
              eventIds: pagedEventIds,
            })
            .getMany()
        : [];

    const complaintByEventTarget = new Map(
      existingComplaints.map((item) => [`${item.eventId}:${item.target}`, item]),
    );

    const data = pagedEvents.map((item) =>
      this.toCustomerComplaintEventItem(
        item,
        complaintByEventTarget.get(
          `${item.eventId}:${ComplaintTarget.ORGANIZER}`,
        ),
        complaintByEventTarget.get(`${item.eventId}:${ComplaintTarget.ADMIN}`),
      ),
    );

    return {
      data,
      meta: {
        total,
        page,
        perPage,
        pageCount,
      },
    };
  }

  // Customer: lấy chi tiết 1 sự kiện hợp lệ + hạng vé USED + 2 khiếu nại theo kênh (BTC & Quản trị viên)
  async getCustomerComplaintByEvent(userId: number, eventId: number) {
    const { attendance } = await this.assertUserEligibleForEventComplaint(
      userId,
      eventId,
    );

    const complaints = await this.createComplaintDetailQueryBuilder()
      .where('complaint.userId = :userId', { userId })
      .andWhere('complaint.eventId = :eventId', { eventId })
      .getMany();

    const organizerComplaint =
      complaints.find((item) => item.target === ComplaintTarget.ORGANIZER) ??
      null;
    const adminComplaint =
      complaints.find((item) => item.target === ComplaintTarget.ADMIN) ?? null;

    return this.toCustomerComplaintEventItem(
      attendance,
      organizerComplaint,
      adminComplaint,
    );
  }

  private getDuplicateComplaintMessage(target: ComplaintTarget): string {
    return target === ComplaintTarget.ORGANIZER
      ? 'Bạn đã gửi khiếu nại tới Nhà tổ chức cho sự kiện này rồi'
      : 'Bạn đã gửi khiếu nại tới Quản trị viên cho sự kiện này rồi';
  }

  // Customer: tạo khiếu nại mới (tối đa 1 đơn/kênh/sự kiện, tối đa 1 ảnh, lưu snapshot hạng vé)
  async createComplaint(userId: number, dto: CreateComplaintDto) {
    const { event, attendance } =
      await this.assertUserEligibleForEventComplaint(userId, dto.eventId);

    const existing = await this.complaintRepo.findOne({
      where: { userId, eventId: dto.eventId, target: dto.target },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        this.getDuplicateComplaintMessage(dto.target),
      );
    }

    const tierSnapshots = this.resolveSelectedTierSnapshots(
      attendance.usedTiers,
      dto.selectedTierIds,
    );

    try {
      const savedComplaint = await this.complaintRepo.manager.transaction(
        async (manager) => {
          const complaintEntity = manager.create(EventComplaint, {
            userId,
            eventId: dto.eventId,
            target: dto.target,
            title: dto.title,
            content: dto.content,
            imageUrl: dto.imageUrl ?? null,
            status: ComplaintStatus.PENDING,
          });
          const saved = await manager.save(EventComplaint, complaintEntity);

          saved.complaintTicketTiers = await this.saveComplaintTierSnapshots(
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
        throw new ConflictException(
          this.getDuplicateComplaintMessage(dto.target),
        );
      }
      throw error;
    }
  }

  // Customer: cập nhật khiếu nại (khóa khi status !== PENDING)
  async updateMyComplaint(
    complaintId: number,
    userId: number,
    dto: UpdateComplaintDto,
  ) {
    const complaint = await this.createComplaintDetailQueryBuilder()
      .where('complaint.id = :complaintId', { complaintId })
      .getOne();

    if (!complaint) {
      throw new NotFoundException('Không tìm thấy khiếu nại');
    }

    if (complaint.userId !== userId) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa khiếu nại này');
    }

    this.assertComplaintMutableByCustomer(complaint, 'chỉnh sửa');

    let nextTierSnapshots:
      | Array<{ ticketTierId: number; tierNameSnapshot: string }>
      | undefined;

    if (dto.selectedTierIds !== undefined) {
      const attendanceMap = await this.getUsedEventAttendanceMap(userId, {
        eventIds: [complaint.eventId],
      });
      const usedTiers = attendanceMap.get(complaint.eventId)?.usedTiers ?? [];
      nextTierSnapshots = this.resolveSelectedTierSnapshots(
        usedTiers,
        dto.selectedTierIds,
      );
    }

    const updated = await this.complaintRepo.manager.transaction(
      async (manager) => {
        if (dto.title !== undefined) {
          complaint.title = dto.title;
        }
        if (dto.content !== undefined) {
          complaint.content = dto.content;
        }
        if (dto.imageUrl !== undefined) {
          complaint.imageUrl = dto.imageUrl;
        }

        const saved = await manager.save(EventComplaint, complaint);

        if (nextTierSnapshots !== undefined) {
          await manager.delete(ComplaintTicketTier, {
            complaintId: complaint.id,
          });
          saved.complaintTicketTiers = await this.saveComplaintTierSnapshots(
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

  // Customer: xóa khiếu nại (khóa khi status !== PENDING)
  async deleteMyComplaint(complaintId: number, userId: number) {
    const complaint = await this.complaintRepo.findOne({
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

    this.assertComplaintMutableByCustomer(complaint, 'xóa');

    await this.complaintRepo.remove(complaint);

    return {
      message: 'Đã xóa khiếu nại thành công',
    };
  }

  private async getAdminSummary(): Promise<ComplaintSummary> {
    const qb = this.complaintRepo
      .createQueryBuilder('complaint')
      .where('complaint.target = :adminTarget', {
        adminTarget: ComplaintTarget.ADMIN,
      })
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
        adminTarget: ComplaintTarget.ADMIN,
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

  private createOrganizerComplaintQueryBuilder(): SelectQueryBuilder<EventComplaint> {
    return this.complaintRepo
      .createQueryBuilder('complaint')
      .innerJoin('complaint.event', 'event')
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
      .leftJoin('complaint.user', 'user')
      .addSelect(['user.id', 'user.fullName'])
      .leftJoinAndSelect(
        'complaint.complaintTicketTiers',
        'complaintTicketTiers',
      );
  }

  // Organizer: xem danh sách khiếu nại gửi riêng cho BTC (target = ORGANIZER, lọc categoryId & 2 trạng thái)
  async getOrganizerComplaints(
    organizerId: number,
    query: GetOrganizerComplaintsQueryDto,
  ) {
    const qb = this.createOrganizerComplaintQueryBuilder()
      .where('event.organizerId = :organizerId', { organizerId })
      .andWhere('complaint.target = :organizerTarget', {
        organizerTarget: ComplaintTarget.ORGANIZER,
      });

    if (query.categoryId !== undefined) {
      qb.andWhere('event.categoryId = :categoryId', {
        categoryId: query.categoryId,
      });
    }

    if (query.handlingStatus === 'resolved') {
      qb.andWhere('complaint.status = :resolvedStatus', {
        resolvedStatus: ComplaintStatus.RESOLVED,
      });
    } else if (query.handlingStatus === 'pending') {
      qb.andWhere('complaint.status = :pendingStatus', {
        pendingStatus: ComplaintStatus.PENDING,
      });
    }

    if (query.search) {
      qb.andWhere(
        '(event.title LIKE :searchPattern OR user.fullName LIKE :searchPattern OR complaint.title LIKE :searchPattern OR complaint.content LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    const paginated = await paginateQuery(
      qb,
      query,
      COMPLAINT_SORT_COLUMNS,
      'complaint.createdAt',
      'DESC',
    );

    return {
      data: paginated.data.map(serializeOrganizerComplaint),
      meta: paginated.meta,
    };
  }

  // Organizer: phản hồi trực tiếp & chốt xử lý khiếu nại kênh ORGANIZER (chỉ được phản hồi 1 lần)
  async replyOrganizerComplaint(
    complaintId: number,
    organizerId: number,
    dto: OrganizerReplyComplaintDto,
  ) {
    const existing = await this.complaintRepo
      .createQueryBuilder('complaint')
      .innerJoin('complaint.event', 'event')
      .addSelect(['event.id', 'event.organizerId'])
      .where('complaint.id = :complaintId', { complaintId })
      .andWhere('complaint.target = :organizerTarget', {
        organizerTarget: ComplaintTarget.ORGANIZER,
      })
      .getOne();

    if (!existing) {
      throw new NotFoundException('Không tìm thấy khiếu nại');
    }

    if (existing.event?.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Bạn không có quyền phản hồi khiếu nại của sự kiện khác',
      );
    }

    if (existing.status === ComplaintStatus.RESOLVED) {
      throw new BadRequestException(
        'Khiếu nại này đã được phản hồi và chốt xử lý nên không thể chỉnh sửa',
      );
    }

    const now = new Date();
    existing.status = ComplaintStatus.RESOLVED;
    existing.organizerReply = dto.reply;
    existing.organizerRepliedAt = now;
    existing.handledBy = organizerId;
    existing.handledAt = now;

    await this.complaintRepo.save(existing);

    const reloaded = await this.createOrganizerComplaintQueryBuilder()
      .where('complaint.id = :complaintId', { complaintId })
      .andWhere('complaint.target = :organizerTarget', {
        organizerTarget: ComplaintTarget.ORGANIZER,
      })
      .getOneOrFail();

    return {
      message: 'Đã gửi phản hồi xử lý khiếu nại thành công',
      complaint: serializeOrganizerComplaint(reloaded),
    };
  }

  // Admin: xem bảng quản lý khiếu nại kênh ADMIN (phân trang server cho DataTable)
  async getAdminComplaints(query: GetAdminComplaintsQueryDto) {
    const qb = this.createComplaintDetailQueryBuilder(true).where(
      'complaint.target = :adminTarget',
      { adminTarget: ComplaintTarget.ADMIN },
    );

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
      this.getAdminSummary(),
    ]);

    return {
      summary,
      data: result.data.map(serializeAdminComplaint),
      meta: result.meta,
    };
  }

  // Admin: xem chi tiết 1 khiếu nại kênh ADMIN (đầy đủ thông tin khách hàng, sự kiện & BTC)
  async getAdminComplaintById(complaintId: number) {
    const complaint = await this.createComplaintDetailQueryBuilder(true)
      .where('complaint.id = :complaintId', { complaintId })
      .andWhere('complaint.target = :adminTarget', {
        adminTarget: ComplaintTarget.ADMIN,
      })
      .getOne();

    if (!complaint) {
      throw new NotFoundException('Không tìm thấy khiếu nại');
    }

    return serializeAdminComplaint(complaint);
  }

  // Admin: xác nhận sẽ xử lý (PROCESSING) hoặc chốt giải quyết (RESOLVED) kèm phản hồi trên kênh ADMIN
  async handleComplaint(
    complaintId: number,
    adminId: number,
    dto: AdminHandleComplaintDto,
  ) {
    const existing = await this.complaintRepo.findOne({
      where: { id: complaintId, target: ComplaintTarget.ADMIN },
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

    await this.complaintRepo.save(existing);

    const reloaded = await this.createComplaintDetailQueryBuilder(true)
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
}
