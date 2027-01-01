import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  MS_PER_DAY,
  PAYOUT_DELAY_DAYS,
} from '../../common/constants/platform.constants.js';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import { NotificationMailService } from '../../mail/services/notification-mail.service.js';
import { GetAdminEventsQueryDto } from '../dto/get-admin-events-query.dto.js';
import { RejectEventDto } from '../dto/reject-event.dto.js';
import { Event } from '../entities/event.entity.js';
import { EventStatus } from '../enums/event-status.enum.js';
import { EVENT_SORT_COLUMNS } from '../events.constants.js';
import { createEventBaseQuery } from '../events.serializer.js';

@Injectable()
export class AdminEventsService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly notificationMailService: NotificationMailService,
  ) {}

  private async moderatePendingEvent(
    eventId: number,
    mutate: (event: Event) => void,
    message: string,
    approved: boolean,
  ) {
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

      mutate(event);
      return manager.save(Event, event);
    });

    void this.notificationMailService.sendEventModerationEmail(
      saved.id,
      approved,
      saved.rejectionReason,
    );

    const reloaded = await createEventBaseQuery(this.eventRepo, 'admin')
      .where('event.id = :id', { id: saved.id })
      .getOne();

    return {
      message,
      event: reloaded ?? saved,
    };
  }

  getAdminEvents(query: GetAdminEventsQueryDto) {
    const qb = createEventBaseQuery(this.eventRepo, 'admin');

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
      const t7Cutoff = new Date(now.getTime() - PAYOUT_DELAY_DAYS * MS_PER_DAY);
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
    const event = await createEventBaseQuery(this.eventRepo, 'admin')
      .where('event.id = :id', { id: eventId })
      .getOne();

    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    return event;
  }

  approveEvent(eventId: number, adminId: number) {
    return this.moderatePendingEvent(
      eventId,
      (event) => {
        event.status = EventStatus.PUBLISHED;
        event.approvedBy = adminId;
        event.rejectionReason = null;
      },
      'Đã phê duyệt và đăng sự kiện',
      true,
    );
  }

  rejectEvent(eventId: number, dto: RejectEventDto) {
    return this.moderatePendingEvent(
      eventId,
      (event) => {
        event.status = EventStatus.REJECTED;
        event.rejectionReason = dto.rejectionReason;
        event.approvedBy = null;
      },
      'Đã từ chối sự kiện',
      false,
    );
  }
}
