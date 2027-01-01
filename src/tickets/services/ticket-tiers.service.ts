import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, type EntityManager } from 'typeorm';
import { isDuplicateEntryError } from '../../common/utils/db-error.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { OrderHoldService } from '../../redis/order-hold.service.js';
import { CreateTicketTierDto } from '../dto/create-ticket-tier.dto.js';
import { UpdateSeatMapDto } from '../dto/update-seat-map.dto.js';
import { UpdateSeatMapZonesDto } from '../dto/update-seat-map-zones.dto.js';
import { UpdateTicketTierDto } from '../dto/update-ticket-tier.dto.js';
import { TicketTier } from '../entities/ticket-tier.entity.js';
import { normalizeSeatMapShape } from '../utils/seat-map-shape.util.js';
import { MAX_TIERS_PER_EVENT } from '../tickets.constants.js';
import { serializeTicketTier } from '../tickets.serializer.js';

@Injectable()
export class TicketTiersService {
  constructor(
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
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

  private async lockOwnedEditableTier(
    manager: EntityManager,
    tierId: number,
    organizerId: number,
  ): Promise<{ event: Event; tier: TicketTier }> {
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

    return { event, tier };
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
      if (nextSeatMapUrl === null) {
        await manager.update(TicketTier, { eventId }, { mapShape: null });
      }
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

  async updateSeatMapZones(
    eventId: number,
    organizerId: number,
    dto: UpdateSeatMapZonesDto,
  ) {
    return this.eventRepo.manager.transaction(async (manager) => {
      const event = await this.getOwnedEventForUpdate(
        manager,
        eventId,
        organizerId,
      );
      this.assertEditableEvent(event);

      const seenIds = new Set<number>();
      for (const zone of dto.zones) {
        if (seenIds.has(zone.ticketTierId)) {
          throw new BadRequestException(
            'Danh sách vùng sơ đồ có ticketTierId bị trùng',
          );
        }
        seenIds.add(zone.ticketTierId);
      }

      const hasAnyShape = dto.zones.some((z) => z.mapShape !== null);
      if (hasAnyShape && !event.seatMapUrl) {
        throw new BadRequestException(
          'Vui lòng tải lên ảnh sơ đồ vùng trước khi gắn vùng tương tác',
        );
      }

      const tiers = await manager.find(TicketTier, {
        where: { eventId },
        order: { id: 'ASC' },
      });
      const tierMap = new Map(tiers.map((tier) => [tier.id, tier]));

      for (const zone of dto.zones) {
        if (!tierMap.has(zone.ticketTierId)) {
          throw new BadRequestException(
            `Vùng vé #${zone.ticketTierId} không thuộc sự kiện này`,
          );
        }
      }

      const tiersToSave: TicketTier[] = [];
      for (const zone of dto.zones) {
        const tier = tierMap.get(zone.ticketTierId);
        if (!tier) continue;
        tier.mapShape = normalizeSeatMapShape(zone.mapShape);
        tiersToSave.push(tier);
      }

      if (tiersToSave.length > 0) {
        await manager.save(TicketTier, tiersToSave);
      }

      const requiresReapproval =
        tiersToSave.length > 0
          ? await this.applyEventReapproval(manager, event)
          : false;

      return {
        message: requiresReapproval
          ? 'Đã lưu vùng sơ đồ tương tác và gửi chờ Admin duyệt lại'
          : 'Đã lưu vùng sơ đồ tương tác',
        eventStatus: event.status,
        ticketTiers: tiers.map((tier) => serializeTicketTier(tier)),
      };
    });
  }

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

  async updateTicketTier(
    tierId: number,
    organizerId: number,
    dto: UpdateTicketTierDto,
  ) {
    return this.eventRepo.manager.transaction(async (manager) => {
      const { event, tier } = await this.lockOwnedEditableTier(
        manager,
        tierId,
        organizerId,
      );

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

  async deleteTicketTier(tierId: number, organizerId: number) {
    return this.eventRepo.manager.transaction(async (manager) => {
      const { event, tier } = await this.lockOwnedEditableTier(
        manager,
        tierId,
        organizerId,
      );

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
}
