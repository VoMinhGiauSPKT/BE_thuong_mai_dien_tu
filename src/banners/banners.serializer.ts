import { Brackets, type Repository } from 'typeorm';
import { toLikePattern } from '../common/utils/query.util.js';
import type { GetBannerBookingsQueryDto } from './dto/get-banner-bookings-query.dto.js';
import type { BannerBooking } from './entities/banner-booking.entity.js';
import { BannerBookingStatus } from './enums/banner-booking-status.enum.js';

export function serializeBannerBooking(booking: BannerBooking) {
  return {
    id: booking.id,
    bookingCode: booking.bookingCode,
    eventId: booking.eventId,
    organizerId: booking.organizerId,
    slotNumber: booking.slotNumber,
    amount: Number(booking.amount),
    startAt: booking.startAt,
    endAt: booking.endAt,
    status: booking.status,
    paymentExpiresAt: booking.paymentExpiresAt,
    paidAt: booking.paidAt,
    paymentRef: booking.paymentRef,
    approvedBy: booking.approvedBy,
    rejectionReason: booking.rejectionReason,
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
    event: booking.event
      ? {
          id: booking.event.id,
          title: booking.event.title,
          slug: booking.event.slug,
          bannerUrl: booking.event.bannerUrl,
          city: booking.event.city,
          startTime: booking.event.startTime,
          endTime: booking.event.endTime,
          status: booking.event.status,
          category: booking.event.category
            ? {
                id: booking.event.category.id,
                name: booking.event.category.name,
                slug: booking.event.category.slug,
              }
            : undefined,
        }
      : undefined,
    organizer: booking.organizer
      ? {
          id: booking.organizer.id,
          fullName: booking.organizer.fullName,
          email: booking.organizer.email,
          organizationName: booking.organizer.organizationName,
        }
      : undefined,
  };
}

export function createBannerBookingListQuery(
  bookingRepo: Repository<BannerBooking>,
  includeOrganizer: boolean,
) {
  const qb = bookingRepo
    .createQueryBuilder('booking')
    .leftJoin('booking.event', 'event')
    .leftJoin('event.category', 'category')
    .addSelect([
      'event.id',
      'event.title',
      'event.slug',
      'event.bannerUrl',
      'event.city',
      'event.startTime',
      'event.endTime',
      'event.status',
      'category.id',
      'category.name',
      'category.slug',
    ]);

  if (includeOrganizer) {
    qb.leftJoin('booking.organizer', 'organizer').addSelect([
      'organizer.id',
      'organizer.fullName',
      'organizer.email',
      'organizer.organizationName',
    ]);
  }

  return qb;
}

export function applyBannerGroupAndSearchFilters(
  qb: ReturnType<typeof createBannerBookingListQuery>,
  query: GetBannerBookingsQueryDto,
  includeOrganizer: boolean,
) {
  switch (query.group) {
    case 'PENDING_APPROVAL':
      qb.andWhere('booking.status = :status', {
        status: BannerBookingStatus.PENDING_APPROVAL,
      });
      break;
    case 'PENDING_PAYMENT':
      qb.andWhere('booking.status = :status', {
        status: BannerBookingStatus.PENDING_PAYMENT,
      });
      break;
    case 'ACTIVE':
      qb.andWhere('booking.status = :status', {
        status: BannerBookingStatus.ACTIVE,
      });
      break;
    case 'HISTORY':
      qb.andWhere('booking.status IN (:...statuses)', {
        statuses: [
          BannerBookingStatus.EXPIRED,
          BannerBookingStatus.REJECTED,
          BannerBookingStatus.CANCELLED,
        ],
      });
      break;
  }

  if (query.search) {
    const pattern = toLikePattern(query.search);
    qb.andWhere(
      new Brackets((sub) => {
        sub
          .where('booking.bookingCode LIKE :pattern', { pattern })
          .orWhere('event.title LIKE :pattern', { pattern });
        if (includeOrganizer) {
          sub
            .orWhere('organizer.organizationName LIKE :pattern', { pattern })
            .orWhere('organizer.email LIKE :pattern', { pattern });
        }
      }),
    );
  }
}
