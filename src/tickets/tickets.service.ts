import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager } from 'typeorm';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { toLikePattern } from '../common/utils/query.util.js';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { OrderHoldService } from '../redis/order-hold.service.js';
import { CreateTicketTierDto } from './dto/create-ticket-tier.dto.js';
import { GetMyTicketEventsQueryDto } from './dto/get-my-ticket-events-query.dto.js';
import { UpdateSeatMapDto } from './dto/update-seat-map.dto.js';
import { UpdateTicketTierDto } from './dto/update-ticket-tier.dto.js';
import { TicketTier } from './entities/ticket-tier.entity.js';
import { Ticket } from './entities/ticket.entity.js';
import { TicketStatus } from './enums/ticket-status.enum.js';
import {
  DEFAULT_MY_TICKET_EVENTS_PER_PAGE,
  MAX_TIERS_PER_EVENT,
} from './tickets.constants.js';
import {
  serializeMyTicket,
  serializeTicketTier,
} from './tickets.serializer.js';

@Injectable()
export class TicketsService {
  constructor(
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly orderHoldService: OrderHoldService,
  ) {}

  private async getOwnedEventForUpdate(
    manager: EntityManager,
    eventId: number,
    organizerId: number,
  ): Promise<Event> {
    const event = await manager.findOne(Event, {
      where: { id: eventId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Bạn không có quyền thao tác trên sự kiện này',
      );
    }

    return event;
  }

  private assertEditableEvent(event: Event) {
    if (event.status === EventStatus.PUBLISHED) {
      throw new BadRequestException(
        'Không thể chỉnh sửa sơ đồ hoặc vùng vé của sự kiện đã được phê duyệt',
      );
    }

    if (event.status === EventStatus.COMPLETED) {
      throw new BadRequestException(
        'Không thể chỉnh sửa sơ đồ hoặc vùng vé của sự kiện đã kết thúc',
      );
    }
  }

  private async applyEventReapproval(
    manager: EntityManager,
    event: Event,
  ): Promise<boolean> {
    const requiresReapproval = event.status === EventStatus.REJECTED;

    if (!requiresReapproval) {
      return false;
    }

    event.status = EventStatus.PENDING_APPROVAL;
    event.approvedBy = null;
    event.rejectionReason = null;
    await manager.save(Event, event);
    return true;
  }

  private async assertUniqueTierName(
    manager: EntityManager,
    eventId: number,
    name: string,
    excludeTierId?: number,
  ) {
    const qb = manager
      .createQueryBuilder(TicketTier, 'tier')
      .where('tier.eventId = :eventId', { eventId })
      .andWhere('LOWER(tier.name) = LOWER(:name)', { name });

    if (excludeTierId !== undefined) {
      qb.andWhere('tier.id != :excludeTierId', { excludeTierId });
    }

    const existing = await qb.getOne();
    if (existing) {
      throw new ConflictException('Tên vùng vé đã tồn tại trong sự kiện này');
    }
  }

  private async findTiersForEvent(eventId: number, includeHeld = false) {
    const tiers = await this.ticketTierRepo.find({
      where: { eventId },
      order: { id: 'ASC' },
    });
    if (!includeHeld || tiers.length === 0) {
      return tiers.map((tier) => serializeTicketTier(tier));
    }
    const heldMap = await this.orderHoldService.getHeldQuantities(
      tiers.map((tier) => tier.id),
    );
    return tiers.map((tier) =>
      serializeTicketTier(tier, heldMap.get(tier.id) ?? 0),
    );
  }

  // API 1: Organizer cập nhật hoặc xóa ảnh sơ đồ vùng
  async updateSeatMap(
    eventId: number,
    organizerId: number,
    dto: UpdateSeatMapDto,
  ) {
    return this.eventRepo.manager.transaction(async (manager) => {
      const event = await this.getOwnedEventForUpdate(
        manager,
        eventId,
        organizerId,
      );
      this.assertEditableEvent(event);

      const nextSeatMapUrl = dto.seatMapUrl ?? null;
      if (event.seatMapUrl === nextSeatMapUrl) {
        return {
          message: nextSeatMapUrl
            ? 'Ảnh sơ đồ vùng không có thay đổi'
            : 'Sự kiện chưa có ảnh sơ đồ vùng',
          seatMapUrl: event.seatMapUrl,
          eventStatus: event.status,
        };
      }

      event.seatMapUrl = nextSeatMapUrl;
      const requiresReapproval = await this.applyEventReapproval(
        manager,
        event,
      );
      const saved = requiresReapproval
        ? event
        : await manager.save(Event, event);

      const baseMessage = saved.seatMapUrl
        ? 'Đã cập nhật ảnh sơ đồ vùng'
        : 'Đã xóa ảnh sơ đồ vùng';

      return {
        message: requiresReapproval
          ? `${baseMessage} và gửi chờ Admin duyệt lại`
          : baseMessage,
        seatMapUrl: saved.seatMapUrl,
        eventStatus: saved.status,
      };
    });
  }

  // API 2: Organizer tạo mới 1 vùng vé
  async createTicketTier(
    eventId: number,
    organizerId: number,
    dto: CreateTicketTierDto,
  ) {
    return this.eventRepo.manager.transaction(async (manager) => {
      const event = await this.getOwnedEventForUpdate(
        manager,
        eventId,
        organizerId,
      );
      this.assertEditableEvent(event);

      const currentCount = await manager.countBy(TicketTier, { eventId });
      if (currentCount >= MAX_TIERS_PER_EVENT) {
        throw new BadRequestException(
          `Mỗi sự kiện tối đa ${MAX_TIERS_PER_EVENT} vùng vé`,
        );
      }

      await this.assertUniqueTierName(manager, eventId, dto.name);

      const tier = manager.create(TicketTier, {
        eventId,
        name: dto.name,
        price: dto.price,
        totalQuantity: dto.totalQuantity,
        soldQuantity: 0,
      });

      let saved: TicketTier;
      try {
        saved = await manager.save(TicketTier, tier);
      } catch (error) {
        if (isDuplicateEntryError(error)) {
          throw new ConflictException(
            'Tên vùng vé đã tồn tại trong sự kiện này',
          );
        }
        throw error;
      }

      const requiresReapproval = await this.applyEventReapproval(
        manager,
        event,
      );

      return {
        message: requiresReapproval
          ? 'Tạo vùng vé thành công và gửi chờ Admin duyệt lại'
          : 'Tạo vùng vé thành công',
        ticketTier: serializeTicketTier(saved),
        eventStatus: event.status,
      };
    });
  }

  // API 3: Organizer lấy danh sách vùng vé kèm ảnh sơ đồ vùng
  async getOrganizerTicketTiers(eventId: number, organizerId: number) {
    const event = await this.eventRepo.findOne({
      where: { id: eventId },
      select: { id: true, organizerId: true, seatMapUrl: true },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Bạn không có quyền thao tác trên sự kiện này',
      );
    }

    const ticketTiers = await this.findTiersForEvent(event.id);

    return {
      seatMapUrl: event.seatMapUrl,
      ticketTiers,
    };
  }

  // API 4: Organizer sửa thông tin vùng vé
  async updateTicketTier(
    tierId: number,
    organizerId: number,
    dto: UpdateTicketTierDto,
  ) {
    return this.eventRepo.manager.transaction(async (manager) => {
      const tierRef = await manager.findOne(TicketTier, {
        where: { id: tierId },
        select: { id: true, eventId: true },
      });
      if (!tierRef) {
        throw new NotFoundException('Không tìm thấy vùng vé');
      }

      // Luôn khóa theo thứ tự Event -> TicketTier để tránh deadlock
      const event = await this.getOwnedEventForUpdate(
        manager,
        tierRef.eventId,
        organizerId,
      );
      this.assertEditableEvent(event);

      const tier = await manager.findOne(TicketTier, {
        where: { id: tierId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tier) {
        throw new NotFoundException('Không tìm thấy vùng vé');
      }

      if (
        dto.totalQuantity !== undefined &&
        dto.totalQuantity < tier.soldQuantity
      ) {
        throw new BadRequestException(
          `Số lượng chỗ không thể nhỏ hơn số vé đã bán (${tier.soldQuantity})`,
        );
      }

      if (
        dto.name !== undefined &&
        dto.name.toLowerCase() !== tier.name.toLowerCase()
      ) {
        await this.assertUniqueTierName(
          manager,
          tier.eventId,
          dto.name,
          tier.id,
        );
      }

      if (dto.name !== undefined) tier.name = dto.name;
      if (dto.price !== undefined) tier.price = dto.price;
      if (dto.totalQuantity !== undefined)
        tier.totalQuantity = dto.totalQuantity;

      let saved: TicketTier;
      try {
        saved = await manager.save(TicketTier, tier);
      } catch (error) {
        if (isDuplicateEntryError(error)) {
          throw new ConflictException(
            'Tên vùng vé đã tồn tại trong sự kiện này',
          );
        }
        throw error;
      }

      const requiresReapproval = await this.applyEventReapproval(
        manager,
        event,
      );

      return {
        message: requiresReapproval
          ? 'Cập nhật vùng vé thành công và gửi chờ Admin duyệt lại'
          : 'Cập nhật vùng vé thành công',
        ticketTier: serializeTicketTier(saved),
        eventStatus: event.status,
      };
    });
  }

  // API 5: Organizer xóa vùng vé (chỉ khi soldQuantity === 0)
  async deleteTicketTier(tierId: number, organizerId: number) {
    return this.eventRepo.manager.transaction(async (manager) => {
      const tierRef = await manager.findOne(TicketTier, {
        where: { id: tierId },
        select: { id: true, eventId: true },
      });
      if (!tierRef) {
        throw new NotFoundException('Không tìm thấy vùng vé');
      }

      // Luôn khóa theo thứ tự Event -> TicketTier để tránh deadlock
      const event = await this.getOwnedEventForUpdate(
        manager,
        tierRef.eventId,
        organizerId,
      );
      this.assertEditableEvent(event);

      const tier = await manager.findOne(TicketTier, {
        where: { id: tierId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tier) {
        throw new NotFoundException('Không tìm thấy vùng vé');
      }

      if (tier.soldQuantity > 0) {
        throw new BadRequestException(
          'Không thể xóa vùng vé đã có người đặt mua',
        );
      }

      await manager.remove(TicketTier, tier);
      const requiresReapproval = await this.applyEventReapproval(
        manager,
        event,
      );

      return {
        message: requiresReapproval
          ? 'Đã xóa vùng vé và gửi chờ Admin duyệt lại'
          : 'Đã xóa vùng vé thành công',
        eventStatus: event.status,
      };
    });
  }

  // API 6: Admin xem sơ đồ vùng & danh sách vùng vé của sự kiện
  async getAdminEventTickets(eventId: number) {
    const event = await this.eventRepo.findOne({
      where: { id: eventId },
      select: { id: true, seatMapUrl: true },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    const ticketTiers = await this.findTiersForEvent(event.id);

    return {
      seatMapUrl: event.seatMapUrl,
      ticketTiers,
    };
  }

  // API 7: Public lấy sơ đồ vùng & vùng vé của sự kiện đang mở bán / đã diễn ra
  async getPublicEventTickets(slug: string) {
    const event = await this.eventRepo.findOne({
      where: {
        slug: slug.trim(),
        status: In([EventStatus.PUBLISHED, EventStatus.COMPLETED]),
      },
      select: { id: true, seatMapUrl: true },
    });

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    const ticketTiers = await this.findTiersForEvent(event.id, true);

    return {
      seatMapUrl: event.seatMapUrl,
      ticketTiers,
    };
  }

  // API 8 (Bước 4): Khách hàng lấy vé QR đã mua (hỗ trợ lọc theo eventId)
  async getMyTickets(userId: number, eventId?: number) {
    const qb = this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoin('ticket.event', 'event')
      .addSelect([
        'event.id',
        'event.title',
        'event.slug',
        'event.bannerUrl',
        'event.hotline',
        'event.startTime',
        'event.endTime',
        'event.venueName',
        'event.address',
        'event.city',
      ])
      .leftJoin('event.organizer', 'organizer')
      .addSelect([
        'organizer.id',
        'organizer.organizationName',
        'organizer.phone',
      ])
      .leftJoin('ticket.ticketTier', 'ticketTier')
      .addSelect(['ticketTier.id', 'ticketTier.name', 'ticketTier.price'])
      .leftJoin('ticket.order', 'order')
      .addSelect([
        'order.id',
        'order.orderCode',
        'order.status',
        'order.paidAt',
      ])
      .where('ticket.userId = :userId', { userId });

    if (eventId !== undefined && Number.isInteger(eventId) && eventId > 0) {
      qb.andWhere('ticket.eventId = :eventId', { eventId });
    }

    const tickets = await qb.orderBy('ticket.createdAt', 'DESC').getMany();
    return tickets.map(serializeMyTicket);
  }

  // API 9: Danh sách sự kiện đã mua vé (tìm kiếm + lọc tab + phân trang ở server)
  async getMyTicketEvents(userId: number, query: GetMyTicketEventsQueryDto) {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? DEFAULT_MY_TICKET_EVENTS_PER_PAGE;
    const tab = query.tab ?? 'upcoming';
    const now = Date.now();

    const qb = this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoin('ticket.event', 'event')
      .addSelect([
        'event.id',
        'event.title',
        'event.slug',
        'event.bannerUrl',
        'event.startTime',
        'event.endTime',
        'event.venueName',
        'event.address',
        'event.city',
      ])
      .leftJoin('ticket.ticketTier', 'ticketTier')
      .addSelect(['ticketTier.id', 'ticketTier.name'])
      .leftJoin('ticket.order', 'order')
      .addSelect(['order.id', 'order.orderCode'])
      .where('ticket.userId = :userId', { userId });

    if (query.search) {
      qb.andWhere(
        '(event.title LIKE :searchPattern OR event.venueName LIKE :searchPattern OR event.city LIKE :searchPattern OR ticket.ticketCode LIKE :searchPattern OR order.orderCode LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    const tickets = await qb.orderBy('ticket.createdAt', 'DESC').getMany();

    const groupMap = new Map<
      number,
      {
        eventId: number;
        event: Ticket['event'];
        totalTickets: number;
        validCount: number;
        usedCount: number;
        cancelledCount: number;
        tierCountMap: Map<string, number>;
      }
    >();

    for (const ticket of tickets) {
      let group = groupMap.get(ticket.eventId);
      if (!group) {
        group = {
          eventId: ticket.eventId,
          event: ticket.event,
          totalTickets: 0,
          validCount: 0,
          usedCount: 0,
          cancelledCount: 0,
          tierCountMap: new Map<string, number>(),
        };
        groupMap.set(ticket.eventId, group);
      }

      group.totalTickets += 1;
      if (ticket.status === TicketStatus.VALID) group.validCount += 1;
      else if (ticket.status === TicketStatus.USED) group.usedCount += 1;
      else group.cancelledCount += 1;

      const tierName =
        ticket.ticketTier?.name ?? `Vùng #${ticket.ticketTierId}`;
      group.tierCountMap.set(
        tierName,
        (group.tierCountMap.get(tierName) ?? 0) + 1,
      );
    }

    const allGroups = Array.from(groupMap.values()).filter((group) => {
      const eventEndMs = group.event?.endTime
        ? new Date(group.event.endTime).getTime()
        : null;
      const isEventEnded = eventEndMs !== null && eventEndMs < now;
      const isUpcoming = group.validCount > 0 && !isEventEnded;
      return tab === 'upcoming' ? isUpcoming : !isUpcoming;
    });

    const total = allGroups.length;
    const pageCount = Math.max(1, Math.ceil(total / perPage));
    const offset = (page - 1) * perPage;
    const data = allGroups.slice(offset, offset + perPage).map((group) => ({
      eventId: group.eventId,
      event: group.event,
      totalTickets: group.totalTickets,
      validCount: group.validCount,
      usedCount: group.usedCount,
      cancelledCount: group.cancelledCount,
      tierSummary: Array.from(group.tierCountMap.entries()).map(
        ([name, count]) => ({ name, count }),
      ),
    }));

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
}
