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
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { CreateTicketTierDto } from './dto/create-ticket-tier.dto.js';
import { UpdateSeatMapDto } from './dto/update-seat-map.dto.js';
import { UpdateTicketTierDto } from './dto/update-ticket-tier.dto.js';
import { TicketTier } from './entities/ticket-tier.entity.js';
import { MAX_TIERS_PER_EVENT } from './tickets.constants.js';
import { serializeTicketTier } from './tickets.serializer.js';

@Injectable()
export class TicketsService {
  constructor(
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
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
    const requiresReapproval =
      event.status === EventStatus.PUBLISHED ||
      event.status === EventStatus.REJECTED;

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

  private async findTiersForEvent(eventId: number) {
    const tiers = await this.ticketTierRepo.find({
      where: { eventId },
      order: { id: 'ASC' },
    });
    return tiers.map(serializeTicketTier);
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
      const requiresReapproval =
        event.status === EventStatus.PUBLISHED ||
        event.status === EventStatus.REJECTED;

      if (requiresReapproval) {
        event.status = EventStatus.PENDING_APPROVAL;
        event.approvedBy = null;
        event.rejectionReason = null;
      }

      const saved = await manager.save(Event, event);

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
      const tier = await manager.findOne(TicketTier, {
        where: { id: tierId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tier) {
        throw new NotFoundException('Không tìm thấy vùng vé');
      }

      const event = await this.getOwnedEventForUpdate(
        manager,
        tier.eventId,
        organizerId,
      );
      this.assertEditableEvent(event);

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
      const tier = await manager.findOne(TicketTier, {
        where: { id: tierId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tier) {
        throw new NotFoundException('Không tìm thấy vùng vé');
      }

      const event = await this.getOwnedEventForUpdate(
        manager,
        tier.eventId,
        organizerId,
      );
      this.assertEditableEvent(event);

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

    const ticketTiers = await this.findTiersForEvent(event.id);

    return {
      seatMapUrl: event.seatMapUrl,
      ticketTiers,
    };
  }
}
