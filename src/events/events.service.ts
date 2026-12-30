import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { resolveEventSupportHotline } from '../common/utils/hotline.util.js';
import { paginateQuery, toLikePattern } from '../common/utils/query.util.js';
import { slugify } from '../common/utils/string.util.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { serializeTicketTier } from '../tickets/tickets.serializer.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { GetAdminEventsQueryDto } from './dto/get-admin-events-query.dto.js';
import { GetOrganizerEventsQueryDto } from './dto/get-organizer-events-query.dto.js';
import { GetPublicEventsQueryDto } from './dto/get-public-events-query.dto.js';
import { RejectEventDto } from './dto/reject-event.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { Event } from './entities/event.entity.js';
import { EventStatus } from './enums/event-status.enum.js';
import { EVENT_SORT_COLUMNS, PAYOUT_DELAY_DAYS } from './events.constants.js';

@Injectable()
export class EventsService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
  ) {}

  private createEventQuery(
    organizerVisibility: 'none' | 'public' | 'admin',
    includeSupportContact = false,
  ): SelectQueryBuilder<Event> {
    const qb = this.eventRepo.createQueryBuilder('event');

    if (organizerVisibility === 'public') {
      qb.select([
        'event.id',
        'event.categoryId',
        'event.organizerId',
        'event.title',
        'event.slug',
        'event.bannerUrl',
        'event.seatMapUrl',
        'event.description',
        'event.venueName',
        'event.address',
        'event.city',
        ...(includeSupportContact ? ['event.hotline'] : []),
        'event.latitude',
        'event.longitude',
        'event.startTime',
        'event.endTime',
        'event.status',
        'event.createdAt',
        'event.updatedAt',
      ]);
    }

    qb.leftJoin('event.category', 'category').addSelect([
      'category.id',
      'category.name',
      'category.slug',
    ]);

    if (organizerVisibility === 'public') {
      qb.leftJoin('event.organizer', 'organizer').addSelect([
        'organizer.id',
        'organizer.organizationName',
        ...(includeSupportContact ? ['organizer.phone'] : []),
      ]);
    } else if (organizerVisibility === 'admin') {
      qb.leftJoin('event.organizer', 'organizer').addSelect([
        'organizer.id',
        'organizer.fullName',
        'organizer.email',
        'organizer.phone',
        'organizer.organizationName',
      ]);
    }

    return qb;
  }

  private async assertActiveCategory(categoryId: number): Promise<Category> {
    const category = await this.categoryRepo.findOneBy({ id: categoryId });
    if (!category || !category.isActive) {
      throw new BadRequestException(
        'Danh mục không tồn tại hoặc đang tạm ngừng, không thể chọn cho sự kiện',
      );
    }
    return category;
  }

  private validateScheduleAndCoordinates(
    startTime: Date,
    endTime: Date,
    latitude: number | null,
    longitude: number | null,
  ): void {
    if (endTime.getTime() <= startTime.getTime()) {
      throw new BadRequestException(
        'Thời gian kết thúc phải sau thời gian bắt đầu',
      );
    }

    if ((latitude === null) !== (longitude === null)) {
      throw new BadRequestException(
        'Vui lòng cung cấp đầy đủ cả vĩ độ và kinh độ',
      );
    }
  }

  private async generateUniqueSlug(title: string): Promise<string> {
    const base = slugify(title).slice(0, 240);
    for (let attempt = 0; attempt < 5; attempt++) {
      const suffix = randomBytes(3).toString('hex');
      const candidate = `${base}-${suffix}`;
      const exists = await this.eventRepo.existsBy({ slug: candidate });
      if (!exists) {
        return candidate;
      }
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  async createEvent(organizerId: number, dto: CreateEventDto) {
    await this.assertActiveCategory(dto.categoryId);

    const latitude = dto.latitude ?? null;
    const longitude = dto.longitude ?? null;
    this.validateScheduleAndCoordinates(
      dto.startTime,
      dto.endTime,
      latitude,
      longitude,
    );

    const slug = await this.generateUniqueSlug(dto.title);

    if (dto.ticketTiers?.length) {
      const seenNames = new Set<string>();
      for (const tier of dto.ticketTiers) {
        const key = tier.name.toLowerCase();
        if (seenNames.has(key)) {
          throw new ConflictException(
            `Tên vùng vé "${tier.name}" bị trùng trong danh sách`,
          );
        }
        seenNames.add(key);
      }
    }

    const { savedEvent, savedTiers } = await this.eventRepo.manager.transaction(
      async (manager) => {
        const event = manager.create(Event, {
          categoryId: dto.categoryId,
          organizerId,
          approvedBy: null,
          title: dto.title,
          slug,
          bannerUrl: dto.bannerUrl ?? null,
          seatMapUrl: dto.seatMapUrl ?? null,
          description: dto.description,
          venueName: dto.venueName,
          address: dto.address,
          city: dto.city,
          hotline: dto.hotline ?? null,
          latitude,
          longitude,
          startTime: dto.startTime,
          endTime: dto.endTime,
          status: EventStatus.PENDING_APPROVAL,
          rejectionReason: null,
        });

        let createdEvent: Event;
        try {
          createdEvent = await manager.save(Event, event);
        } catch (error) {
          if (isDuplicateEntryError(error)) {
            throw new ConflictException(
              'Slug sự kiện bị trùng, vui lòng thử lại',
            );
          }
          throw error;
        }

        let createdTiers: TicketTier[] = [];
        if (dto.ticketTiers?.length) {
          const tierEntities = dto.ticketTiers.map((tier) =>
            manager.create(TicketTier, {
              eventId: createdEvent.id,
              name: tier.name,
              price: tier.price,
              totalQuantity: tier.totalQuantity,
              soldQuantity: 0,
            }),
          );
          try {
            createdTiers = await manager.save(TicketTier, tierEntities);
          } catch (error) {
            if (isDuplicateEntryError(error)) {
              throw new ConflictException(
                'Danh sách vùng vé có tên bị trùng lặp',
              );
            }
            throw error;
          }
        }

        return { savedEvent: createdEvent, savedTiers: createdTiers };
      },
    );

    const reloaded = await this.createEventQuery('none')
      .where('event.id = :id', { id: savedEvent.id })
      .getOne();

    return {
      message: 'Đã tạo sự kiện và gửi chờ Admin duyệt',
      event: reloaded ?? savedEvent,
      ticketTiers: savedTiers.map(serializeTicketTier),
    };
  }

  getOrganizerEvents(organizerId: number, query: GetOrganizerEventsQueryDto) {
    const qb = this.createEventQuery('none').where(
      'event.organizerId = :organizerId',
      { organizerId },
    );

    if (query.search) {
      qb.andWhere(
        '(event.title LIKE :searchPattern OR event.venueName LIKE :searchPattern OR event.city LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    if (query.status?.length) {
      qb.andWhere('event.status IN (:...statuses)', {
        statuses: query.status,
      });
    }

    if (query.categoryId !== undefined) {
      qb.andWhere('event.categoryId = :categoryId', {
        categoryId: query.categoryId,
      });
    }

    return paginateQuery(
      qb,
      query,
      EVENT_SORT_COLUMNS,
      'event.createdAt',
      'DESC',
    );
  }

  async getOrganizerEventById(eventId: number, organizerId: number) {
    const event = await this.createEventQuery('none')
      .where('event.id = :id', { id: eventId })
      .getOne();

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException('Bạn không có quyền truy cập sự kiện này');
    }

    return event;
  }

  async updateEvent(eventId: number, organizerId: number, dto: UpdateEventDto) {
    const event = await this.eventRepo.findOneBy({ id: eventId });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    if (event.organizerId !== organizerId) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa sự kiện này');
    }

    if (event.status === EventStatus.PUBLISHED) {
      throw new BadRequestException(
        'Không thể chỉnh sửa sự kiện đã được phê duyệt',
      );
    }

    if (event.status === EventStatus.COMPLETED) {
      throw new BadRequestException('Không thể chỉnh sửa sự kiện đã kết thúc');
    }

    if (dto.categoryId !== undefined && dto.categoryId !== event.categoryId) {
      await this.assertActiveCategory(dto.categoryId);
      event.categoryId = dto.categoryId;
    }

    const nextStartTime = dto.startTime ?? event.startTime;
    const nextEndTime = dto.endTime ?? event.endTime;
    const nextLatitude =
      dto.latitude !== undefined ? dto.latitude : event.latitude;
    const nextLongitude =
      dto.longitude !== undefined ? dto.longitude : event.longitude;

    this.validateScheduleAndCoordinates(
      nextStartTime,
      nextEndTime,
      nextLatitude,
      nextLongitude,
    );

    if (dto.title !== undefined) event.title = dto.title;
    if (dto.bannerUrl !== undefined) event.bannerUrl = dto.bannerUrl;
    if (dto.description !== undefined) event.description = dto.description;
    if (dto.venueName !== undefined) event.venueName = dto.venueName;
    if (dto.address !== undefined) event.address = dto.address;
    if (dto.city !== undefined) event.city = dto.city;
    if (dto.hotline !== undefined) event.hotline = dto.hotline;
    event.latitude = nextLatitude;
    event.longitude = nextLongitude;
    event.startTime = nextStartTime;
    event.endTime = nextEndTime;

    const requiresReapproval = event.status === EventStatus.REJECTED;

    if (requiresReapproval) {
      event.status = EventStatus.PENDING_APPROVAL;
      event.rejectionReason = null;
      event.approvedBy = null;
    }

    const saved = await this.eventRepo.save(event);
    const reloaded = await this.createEventQuery('none')
      .where('event.id = :id', { id: saved.id })
      .getOne();

    return {
      message: requiresReapproval
        ? 'Đã cập nhật sự kiện và gửi chờ Admin duyệt lại'
        : 'Cập nhật sự kiện thành công',
      event: reloaded ?? saved,
    };
  }

  getAdminEvents(query: GetAdminEventsQueryDto) {
    const qb = this.createEventQuery('admin');

    if (query.search) {
      qb.andWhere(
        '(event.title LIKE :searchPattern OR event.venueName LIKE :searchPattern OR event.city LIKE :searchPattern OR organizer.organizationName LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    if (query.status?.length) {
      qb.andWhere('event.status IN (:...statuses)', {
        statuses: query.status,
      });
    }

    if (query.categoryId !== undefined) {
      qb.andWhere('event.categoryId = :categoryId', {
        categoryId: query.categoryId,
      });
    }

    if (query.city) {
      qb.andWhere('event.city LIKE :city', {
        city: toLikePattern(query.city),
      });
    }

    if (query.phase) {
      const now = new Date();
      const t7Cutoff = new Date(
        now.getTime() - PAYOUT_DELAY_DAYS * 86_400_000,
      );
      switch (query.phase) {
        case 'ACTIVE':
          qb.andWhere('event.endTime >= :phaseNow', { phaseNow: now });
          break;
        case 'FINISHED':
          qb.andWhere('event.endTime < :phaseNow', { phaseNow: now });
          break;
        case 'UPCOMING':
          qb.andWhere('event.startTime > :phaseNow', { phaseNow: now });
          break;
        case 'ONGOING':
          qb.andWhere(
            'event.startTime <= :phaseNow AND event.endTime >= :phaseNow',
            { phaseNow: now },
          );
          break;
        case 'ENDED':
          qb.andWhere(
            'event.endTime < :phaseNow AND event.endTime > :t7Cutoff',
            { phaseNow: now, t7Cutoff },
          );
          break;
        case 'PAYOUT_READY':
          qb.andWhere('event.endTime <= :t7Cutoff', { t7Cutoff });
          break;
      }
    }

    return paginateQuery(
      qb,
      query,
      EVENT_SORT_COLUMNS,
      'event.createdAt',
      'DESC',
    );
  }

  async getAdminEventById(eventId: number) {
    const event = await this.createEventQuery('admin')
      .where('event.id = :id', { id: eventId })
      .getOne();

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    return event;
  }

  async approveEvent(eventId: number, adminId: number) {
    const saved = await this.eventRepo.manager.transaction(async (manager) => {
      const event = await manager.findOne(Event, {
        where: { id: eventId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!event) {
        throw new NotFoundException('Không tìm thấy sự kiện');
      }

      if (event.status !== EventStatus.PENDING_APPROVAL) {
        throw new BadRequestException(
          'Sự kiện này không ở trạng thái chờ duyệt',
        );
      }

      event.status = EventStatus.PUBLISHED;
      event.approvedBy = adminId;
      event.rejectionReason = null;

      return manager.save(Event, event);
    });

    const reloaded = await this.createEventQuery('admin')
      .where('event.id = :id', { id: saved.id })
      .getOne();

    return {
      message: 'Đã phê duyệt và đăng sự kiện',
      event: reloaded ?? saved,
    };
  }

  async rejectEvent(eventId: number, dto: RejectEventDto) {
    const saved = await this.eventRepo.manager.transaction(async (manager) => {
      const event = await manager.findOne(Event, {
        where: { id: eventId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!event) {
        throw new NotFoundException('Không tìm thấy sự kiện');
      }

      if (event.status !== EventStatus.PENDING_APPROVAL) {
        throw new BadRequestException(
          'Sự kiện này không ở trạng thái chờ duyệt',
        );
      }

      event.status = EventStatus.REJECTED;
      event.rejectionReason = dto.rejectionReason;
      event.approvedBy = null;

      return manager.save(Event, event);
    });

    const reloaded = await this.createEventQuery('admin')
      .where('event.id = :id', { id: saved.id })
      .getOne();

    return {
      message: 'Đã từ chối sự kiện',
      event: reloaded ?? saved,
    };
  }

  getPublicEvents(query: GetPublicEventsQueryDto) {
    // Không lọc category.isActive để các sự kiện đã duyệt thuộc danh mục tạm ngừng vẫn xem được
    const qb = this.createEventQuery('public');
    const now = new Date();

    if (query.phase === 'ENDED') {
      qb.where(
        '(event.status = :completedStatus OR (event.status = :publishedStatus AND event.endTime <= :now))',
        {
          completedStatus: EventStatus.COMPLETED,
          publishedStatus: EventStatus.PUBLISHED,
          now,
        },
      );
    } else if (query.phase === 'ONGOING') {
      qb.where('event.status = :status', {
        status: EventStatus.PUBLISHED,
      }).andWhere('event.startTime <= :now AND event.endTime > :now', { now });
    } else if (query.phase === 'UPCOMING') {
      qb.where('event.status = :status', {
        status: EventStatus.PUBLISHED,
      }).andWhere('event.startTime > :now', { now });
    } else if (query.phase === 'ALL') {
      qb.where('event.status IN (:...statuses)', {
        statuses: [EventStatus.PUBLISHED, EventStatus.COMPLETED],
      });
    } else {
      qb.where('event.status = :status', {
        status: EventStatus.PUBLISHED,
      });
    }

    if (query.from) {
      const fromDate = new Date(`${query.from}T00:00:00+07:00`);
      if (!Number.isNaN(fromDate.getTime())) {
        qb.andWhere('event.endTime >= :fromDate', { fromDate });
      }
    }

    if (query.to) {
      const toDate = new Date(`${query.to}T23:59:59.999+07:00`);
      if (!Number.isNaN(toDate.getTime())) {
        qb.andWhere('event.startTime <= :toDate', { toDate });
      }
    }

    if (query.q) {
      qb.andWhere(
        '(event.title LIKE :qPattern OR event.venueName LIKE :qPattern OR event.city LIKE :qPattern OR category.name LIKE :qPattern)',
        { qPattern: toLikePattern(query.q) },
      );
    }

    if (query.category) {
      qb.andWhere('category.slug = :categorySlug', {
        categorySlug: query.category.toLowerCase(),
      });
    }

    if (query.city) {
      qb.andWhere('event.city LIKE :city', {
        city: toLikePattern(query.city),
      });
    }

    return paginateQuery(
      qb,
      query,
      EVENT_SORT_COLUMNS,
      'event.startTime',
      query.phase === 'ENDED' || query.phase === 'ALL' ? 'DESC' : 'ASC',
    );
  }

  async getPublicEventBySlug(slug: string) {
    const event = await this.createEventQuery('public', true)
      .addSelect('category.isActive')
      .where('event.slug = :slug', { slug: slug.trim() })
      .andWhere('event.status IN (:...statuses)', {
        statuses: [EventStatus.PUBLISHED, EventStatus.COMPLETED],
      })
      .getOne();

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    void this.eventRepo.increment({ id: event.id }, 'viewCount', 1);

    return {
      id: event.id,
      categoryId: event.categoryId,
      organizerId: event.organizerId,
      title: event.title,
      slug: event.slug,
      bannerUrl: event.bannerUrl,
      seatMapUrl: event.seatMapUrl,
      description: event.description,
      venueName: event.venueName,
      address: event.address,
      city: event.city,
      latitude: event.latitude,
      longitude: event.longitude,
      startTime: event.startTime,
      endTime: event.endTime,
      status: event.status,
      viewCount: (event.viewCount ?? 0) + 1,
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
      category: event.category,
      organizer: event.organizer
        ? {
            id: event.organizer.id,
            organizationName: event.organizer.organizationName,
          }
        : undefined,
      supportHotline: resolveEventSupportHotline(event),
    };
  }
}
