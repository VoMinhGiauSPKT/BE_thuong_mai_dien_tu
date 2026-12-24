import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { toLikePattern } from '../common/utils/query.util.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../dashboard/enums/security-event-type.enum.js';
import { SecurityLogService } from '../dashboard/security-log.service.js';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../tickets/enums/ticket-status.enum.js';
import { User } from '../users/entities/user.entity.js';
import {
  DEFAULT_CHECK_IN_EVENTS_PER_PAGE,
  RECENT_CHECK_INS_LIMIT,
} from './check-in.constants.js';
import { GetCheckInEventsQueryDto } from './dto/get-check-in-events-query.dto.js';
import { ScanTicketDto } from './dto/scan-ticket.dto.js';

@Injectable()
export class CheckInService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly securityLogService: SecurityLogService,
  ) {}

  private async resolveAllowedOrganizerId(
    currentUser: JwtPayload,
  ): Promise<number | null> {
    if (currentUser.role === UserRole.ADMIN) {
      return null;
    }

    if (currentUser.role === UserRole.ORGANIZER) {
      return currentUser.sub;
    }

    const staff = await this.userRepo.findOne({
      where: { id: currentUser.sub },
      select: { id: true, parentOrganizerId: true },
    });

    if (!staff?.parentOrganizerId) {
      throw new ForbiddenException(
        'Tài khoản nhân viên chưa được gắn với Nhà tổ chức nào',
      );
    }

    return staff.parentOrganizerId;
  }

  private formatShortDateTime(date: Date): string {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `${hours}:${minutes} ${day}/${month}`;
  }

  private async assertEventAccess(
    eventId: number,
    currentUser: JwtPayload,
  ): Promise<Event> {
    const allowedOrganizerId =
      await this.resolveAllowedOrganizerId(currentUser);

    const event = await this.eventRepo.findOne({
      where: { id: eventId },
      select: {
        id: true,
        organizerId: true,
        title: true,
        slug: true,
        bannerUrl: true,
        startTime: true,
        endTime: true,
        venueName: true,
        city: true,
        status: true,
      },
    });

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    if (
      allowedOrganizerId !== null &&
      event.organizerId !== allowedOrganizerId
    ) {
      throw new ForbiddenException(
        'Bạn không có quyền soát vé cho sự kiện này',
      );
    }

    return event;
  }

  // API 1: Danh sách sự kiện đang PUBLISHED kèm thống kê check-in nhanh (tìm kiếm, lọc, phân trang)
  async getCheckInEvents(
    currentUser: JwtPayload,
    query: GetCheckInEventsQueryDto,
  ) {
    const allowedOrganizerId =
      await this.resolveAllowedOrganizerId(currentUser);
    const page = query.page ?? 1;
    const perPage = query.perPage ?? DEFAULT_CHECK_IN_EVENTS_PER_PAGE;

    const qb = this.eventRepo
      .createQueryBuilder('event')
      .select([
        'event.id',
        'event.title',
        'event.slug',
        'event.bannerUrl',
        'event.startTime',
        'event.endTime',
        'event.venueName',
        'event.city',
        'event.status',
      ])
      .where('event.status = :status', { status: EventStatus.PUBLISHED });

    if (allowedOrganizerId !== null) {
      qb.andWhere('event.organizerId = :organizerId', {
        organizerId: allowedOrganizerId,
      });
    }

    if (query.search) {
      qb.andWhere(
        '(event.title LIKE :searchPattern OR event.venueName LIKE :searchPattern OR event.city LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    if (query.city) {
      qb.andWhere('event.city LIKE :cityPattern', {
        cityPattern: toLikePattern(query.city),
      });
    }

    const [events, total] = await qb
      .orderBy('event.startTime', 'ASC')
      .skip((page - 1) * perPage)
      .take(perPage)
      .getManyAndCount();

    const pageCount = Math.max(1, Math.ceil(total / perPage));

    if (events.length === 0) {
      return {
        data: [],
        meta: { total, page, perPage, pageCount },
      };
    }

    const eventIds = events.map((event) => event.id);
    const statsRows = await this.ticketRepo
      .createQueryBuilder('ticket')
      .select('ticket.eventId', 'eventId')
      .addSelect('COUNT(ticket.id)', 'totalTicketsSold')
      .addSelect(
        `SUM(CASE WHEN ticket.status = :usedStatus THEN 1 ELSE 0 END)`,
        'checkedInCount',
      )
      .where('ticket.eventId IN (:...eventIds)', { eventIds })
      .andWhere('ticket.status IN (:...soldStatuses)', {
        soldStatuses: [TicketStatus.VALID, TicketStatus.USED],
      })
      .setParameter('usedStatus', TicketStatus.USED)
      .groupBy('ticket.eventId')
      .getRawMany<{
        eventId: string;
        totalTicketsSold: string;
        checkedInCount: string;
      }>();

    const statsMap = new Map(
      statsRows.map((row) => [
        Number(row.eventId),
        {
          totalTicketsSold: Number(row.totalTicketsSold ?? 0),
          checkedInCount: Number(row.checkedInCount ?? 0),
        },
      ]),
    );

    const data = events.map((event) => {
      const stats = statsMap.get(event.id) ?? {
        totalTicketsSold: 0,
        checkedInCount: 0,
      };
      return {
        id: event.id,
        title: event.title,
        slug: event.slug,
        bannerUrl: event.bannerUrl,
        startTime: event.startTime,
        endTime: event.endTime,
        venueName: event.venueName,
        city: event.city,
        status: event.status,
        totalTicketsSold: stats.totalTicketsSold,
        checkedInCount: stats.checkedInCount,
      };
    });

    return {
      data,
      meta: { total, page, perPage, pageCount },
    };
  }

  // API 2: Thống kê chi tiết check-in theo vùng vé + 20 lượt quét gần nhất
  async getEventCheckInSummary(eventId: number, currentUser: JwtPayload) {
    const event = await this.assertEventAccess(eventId, currentUser);

    const [tiers, tierStatsRows, recentTickets] = await Promise.all([
      this.ticketTierRepo.find({
        where: { eventId },
        order: { id: 'ASC' },
        select: { id: true, name: true, totalQuantity: true },
      }),
      this.ticketRepo
        .createQueryBuilder('ticket')
        .select('ticket.ticketTierId', 'ticketTierId')
        .addSelect('COUNT(ticket.id)', 'totalTicketsSold')
        .addSelect(
          `SUM(CASE WHEN ticket.status = :usedStatus THEN 1 ELSE 0 END)`,
          'checkedInCount',
        )
        .where('ticket.eventId = :eventId', { eventId })
        .andWhere('ticket.status IN (:...soldStatuses)', {
          soldStatuses: [TicketStatus.VALID, TicketStatus.USED],
        })
        .setParameter('usedStatus', TicketStatus.USED)
        .groupBy('ticket.ticketTierId')
        .getRawMany<{
          ticketTierId: string;
          totalTicketsSold: string;
          checkedInCount: string;
        }>(),
      this.ticketRepo
        .createQueryBuilder('ticket')
        .leftJoin('ticket.user', 'buyer')
        .addSelect(['buyer.id', 'buyer.fullName'])
        .leftJoin('ticket.ticketTier', 'ticketTier')
        .addSelect(['ticketTier.id', 'ticketTier.name'])
        .leftJoin('ticket.checker', 'checker')
        .addSelect(['checker.id', 'checker.fullName'])
        .where('ticket.eventId = :eventId', { eventId })
        .andWhere('ticket.status = :usedStatus', {
          usedStatus: TicketStatus.USED,
        })
        .orderBy('ticket.checkedInAt', 'DESC')
        .take(RECENT_CHECK_INS_LIMIT)
        .getMany(),
    ]);

    const tierStatsMap = new Map(
      tierStatsRows.map((row) => [
        Number(row.ticketTierId),
        {
          totalTicketsSold: Number(row.totalTicketsSold ?? 0),
          checkedInCount: Number(row.checkedInCount ?? 0),
        },
      ]),
    );

    const tierSummaries = tiers.map((tier) => {
      const stats = tierStatsMap.get(tier.id) ?? {
        totalTicketsSold: 0,
        checkedInCount: 0,
      };
      return {
        id: tier.id,
        name: tier.name,
        totalTicketsSold: stats.totalTicketsSold,
        checkedInCount: stats.checkedInCount,
      };
    });

    const totalTicketsSold = tierSummaries.reduce(
      (sum, item) => sum + item.totalTicketsSold,
      0,
    );
    const checkedInCount = tierSummaries.reduce(
      (sum, item) => sum + item.checkedInCount,
      0,
    );

    return {
      event,
      totalTicketsSold,
      checkedInCount,
      remainingCount: Math.max(0, totalTicketsSold - checkedInCount),
      tiers: tierSummaries,
      recentCheckIns: recentTickets.map((ticket) => ({
        id: ticket.id,
        ticketCode: ticket.ticketCode,
        tierName: ticket.ticketTier?.name ?? `Vùng #${ticket.ticketTierId}`,
        buyerName: ticket.user?.fullName ?? `User #${ticket.userId}`,
        checkedInAt: ticket.checkedInAt,
        checkerName: ticket.checker?.fullName ?? 'Nhân viên',
      })),
    };
  }

  // API 3: Quét QR hoặc nhập mã thủ công để check-in (khóa dòng pessimistic_write)
  async scanTicket(dto: ScanTicketDto, currentUser: JwtPayload) {
    await this.assertEventAccess(dto.eventId, currentUser);
    const normalizedCode = dto.ticketCode.trim().toUpperCase();

    return this.ticketRepo.manager.transaction(async (manager) => {
      const ticket = await manager.findOne(Ticket, {
        where: { ticketCode: normalizedCode },
        lock: { mode: 'pessimistic_write' },
      });

      if (!ticket) {
        void this.securityLogService.logEvent({
          eventType: SecurityEventType.CHECKIN_INVALID,
          severity: SecurityLogSeverity.WARNING,
          userId: currentUser.sub,
          actorEmail: currentUser.email,
          targetCode: normalizedCode,
          detail: `Quét mã vé không tồn tại "${normalizedCode}" tại sự kiện #${dto.eventId}`,
        });
        throw new NotFoundException({
          code: 'TICKET_NOT_FOUND',
          message: 'Mã vé không tồn tại',
        });
      }

      if (ticket.eventId !== dto.eventId) {
        void this.securityLogService.logEvent({
          eventType: SecurityEventType.CHECKIN_INVALID,
          severity: SecurityLogSeverity.WARNING,
          userId: currentUser.sub,
          actorEmail: currentUser.email,
          targetCode: normalizedCode,
          detail: `Quét vé sai sự kiện: vé "${normalizedCode}" thuộc sự kiện #${ticket.eventId} nhưng quét tại #${dto.eventId}`,
        });
        throw new BadRequestException({
          code: 'WRONG_EVENT',
          message: 'Vé này thuộc sự kiện khác',
        });
      }

      if (ticket.status === TicketStatus.CANCELLED) {
        void this.securityLogService.logEvent({
          eventType: SecurityEventType.CHECKIN_INVALID,
          severity: SecurityLogSeverity.WARNING,
          userId: currentUser.sub,
          actorEmail: currentUser.email,
          targetCode: normalizedCode,
          detail: `Quét vé đã bị hủy "${normalizedCode}" tại sự kiện #${dto.eventId}`,
        });
        throw new BadRequestException({
          code: 'TICKET_CANCELLED',
          message: 'Vé đã bị hủy',
        });
      }

      if (ticket.status === TicketStatus.USED) {
        void this.securityLogService.logEvent({
          eventType: SecurityEventType.CHECKIN_DUPLICATE,
          severity: SecurityLogSeverity.CRITICAL,
          userId: currentUser.sub,
          actorEmail: currentUser.email,
          targetCode: normalizedCode,
          detail: `Cảnh báo quét trùng vé đã sử dụng "${normalizedCode}" tại sự kiện #${dto.eventId}`,
        });
        const timeText = ticket.checkedInAt
          ? this.formatShortDateTime(ticket.checkedInAt)
          : '';
        throw new ConflictException({
          code: 'ALREADY_USED',
          message: timeText
            ? `Vé đã được sử dụng lúc ${timeText}`
            : 'Vé đã được sử dụng',
          checkedInAt: ticket.checkedInAt,
        });
      }

      ticket.status = TicketStatus.USED;
      ticket.checkedInAt = new Date();
      ticket.checkedInBy = currentUser.sub;
      await manager.save(Ticket, ticket);

      const [buyer, tier] = await Promise.all([
        manager.findOne(User, {
          where: { id: In([ticket.userId]) },
          select: { id: true, fullName: true },
        }),
        manager.findOne(TicketTier, {
          where: { id: ticket.ticketTierId },
          select: { id: true, name: true },
        }),
      ]);

      return {
        code: 'VALID',
        message: 'Check-in thành công',
        ticket: {
          id: ticket.id,
          ticketCode: ticket.ticketCode,
          tierName: tier?.name ?? `Vùng #${ticket.ticketTierId}`,
          buyerName: buyer?.fullName ?? `User #${ticket.userId}`,
          checkedInAt: ticket.checkedInAt,
        },
      };
    });
  }
}
