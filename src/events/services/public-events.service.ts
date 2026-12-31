import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import { GetPublicEventsQueryDto } from '../dto/get-public-events-query.dto.js';
import { Event } from '../entities/event.entity.js';
import { EventStatus } from '../enums/event-status.enum.js';
import { EVENT_SORT_COLUMNS } from '../events.constants.js';
import {
  createEventBaseQuery,
  serializePublicEventDetail,
} from '../events.serializer.js';

@Injectable()
export class PublicEventsService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
  ) {}

  getPublicEvents(query: GetPublicEventsQueryDto) {
    // Không lọc category.isActive để các sự kiện đã duyệt thuộc danh mục tạm ngừng vẫn xem được
    const qb = createEventBaseQuery(this.eventRepo, 'public');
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
    const event = await createEventBaseQuery(this.eventRepo, 'public', true)
      .addSelect('category.isActive')
      .where('event.slug = :slug', { slug: slug.trim() })
      .andWhere('event.status IN (:...statuses)', {
        statuses: [EventStatus.PUBLISHED, EventStatus.COMPLETED],
      })
      .getOne();

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    void this.eventRepo
      .increment({ id: event.id }, 'viewCount', 1)
      .catch(() => undefined);

    return serializePublicEventDetail(event);
  }
}
