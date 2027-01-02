import { BadRequestException, ConflictException } from '@nestjs/common';
import { In, type EntityManager, type Repository } from 'typeorm';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { BANNER_DURATION_DAYS } from '../banners.constants.js';
import { BannerBooking } from '../entities/banner-booking.entity.js';
import { BannerBookingStatus } from '../enums/banner-booking-status.enum.js';

export function normalizeBannerStartAndEnd(
  rawStartDate: string,
  eventEndTime: Date,
): { startAt: Date; endAt: Date } {
  const dateOnly = rawStartDate.slice(0, 10);
  const startAt = new Date(`${dateOnly}T00:00:00+07:00`);
  if (Number.isNaN(startAt.getTime())) {
    throw new BadRequestException('Ngày bắt đầu không hợp lệ');
  }

  const now = new Date();
  const todayVn = new Date(
    now.toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }),
  );
  const startOfTodayVn = new Date(
    `${todayVn.getFullYear()}-${String(todayVn.getMonth() + 1).padStart(2, '0')}-${String(todayVn.getDate()).padStart(2, '0')}T00:00:00+07:00`,
  );

  if (startAt.getTime() < startOfTodayVn.getTime()) {
    throw new BadRequestException(
      'Ngày bắt đầu banner không được nằm trong quá khứ',
    );
  }

  const effectiveStart = startAt.getTime() < now.getTime() ? now : startAt;

  if (eventEndTime.getTime() <= effectiveStart.getTime()) {
    throw new BadRequestException(
      'Sự kiện đã kết thúc trước ngày bắt đầu banner đã chọn',
    );
  }

  const maxEnd = new Date(
    effectiveStart.getTime() + BANNER_DURATION_DAYS * 86_400_000,
  );
  const endAt =
    eventEndTime.getTime() < maxEnd.getTime() ? eventEndTime : maxEnd;

  return { startAt: effectiveStart, endAt };
}

export async function expireOutdatedBannerBookings(
  repo: Repository<BannerBooking>,
): Promise<void> {
  const now = new Date();

  await repo
    .createQueryBuilder()
    .update(BannerBooking)
    .set({ status: BannerBookingStatus.EXPIRED })
    .where('status = :pendingPayment AND paymentExpiresAt <= :now', {
      pendingPayment: BannerBookingStatus.PENDING_PAYMENT,
      now,
    })
    .execute();

  await repo
    .createQueryBuilder()
    .update(BannerBooking)
    .set({ status: BannerBookingStatus.EXPIRED })
    .where('status = :active AND endAt <= :now', {
      active: BannerBookingStatus.ACTIVE,
      now,
    })
    .execute();

  // Tự động chuyển EXPIRED các đơn chờ duyệt khi sự kiện đã kết thúc hoặc không còn PUBLISHED
  const stalePending = await repo
    .createQueryBuilder('booking')
    .innerJoin('booking.event', 'event')
    .select('booking.id')
    .where('booking.status = :pendingApproval', {
      pendingApproval: BannerBookingStatus.PENDING_APPROVAL,
    })
    .andWhere('(event.status != :publishedStatus OR event.endTime <= :now)', {
      publishedStatus: EventStatus.PUBLISHED,
      now,
    })
    .getMany();

  if (stalePending.length > 0) {
    await repo.update(
      { id: In(stalePending.map((b) => b.id)) },
      { status: BannerBookingStatus.EXPIRED },
    );
  }
}

export async function assertNoBannerSlotOverlap(
  manager: EntityManager,
  slotNumber: number,
  startAt: Date,
  endAt: Date,
  excludeBookingId?: number,
): Promise<void> {
  const qb = manager
    .createQueryBuilder(BannerBooking, 'booking')
    .setLock('pessimistic_write')
    .where('booking.slotNumber = :slotNumber', { slotNumber })
    .andWhere('booking.status IN (:...blocking)', {
      blocking: [
        BannerBookingStatus.PENDING_PAYMENT,
        BannerBookingStatus.ACTIVE,
      ],
    })
    .andWhere('booking.startAt < :endAt AND booking.endAt > :startAt', {
      startAt,
      endAt,
    });

  if (excludeBookingId !== undefined) {
    qb.andWhere('booking.id != :excludeBookingId', { excludeBookingId });
  }

  const conflict = await qb.getOne();
  if (conflict) {
    throw new ConflictException(
      `Vị trí ${slotNumber} đã được giữ chỗ hoặc đang chạy trong khoảng thời gian này`,
    );
  }
}
