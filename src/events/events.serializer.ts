import type { Repository, SelectQueryBuilder } from 'typeorm';
import { resolveEventSupportHotline } from '../common/utils/hotline.util.js';
import type { Event } from './entities/event.entity.js';

export type EventOrganizerVisibility = 'none' | 'public' | 'admin';

export function createEventBaseQuery(
  eventRepo: Repository<Event>,
  organizerVisibility: EventOrganizerVisibility,
  includeSupportContact = false,
): SelectQueryBuilder<Event> {
  const qb = eventRepo.createQueryBuilder('event');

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

export function serializePublicEventDetail(event: Event) {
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
