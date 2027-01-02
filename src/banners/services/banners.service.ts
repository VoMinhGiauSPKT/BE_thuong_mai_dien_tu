import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { paginateQuery } from '../../common/utils/query.util.js';
import { generateDatedCode } from '../../common/utils/string.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { NotificationMailService } from '../../mail/services/notification-mail.service.js';
import {
  BANNER_BOOKING_CODE_PREFIX,
  BANNER_DURATION_DAYS,
  BANNER_PAYMENT_HOLD_HOURS,
  BANNER_SLOT_COUNT,
  BANNER_SORT_COLUMNS,
} from '../banners.constants.js';
import {
  applyBannerGroupAndSearchFilters,
  createBannerBookingListQuery,
  serializeBannerBooking,
} from '../banners.serializer.js';
import { CreateBannerBookingDto } from '../dto/create-banner-booking.dto.js';
import { GetBannerBookingsQueryDto } from '../dto/get-banner-bookings-query.dto.js';
import { ReviewBannerBookingDto } from '../dto/review-banner-booking.dto.js';
import { BannerBooking } from '../entities/banner-booking.entity.js';
import { BannerSlot } from '../entities/banner-slot.entity.js';
import { BannerBookingStatus } from '../enums/banner-booking-status.enum.js';
import {
  assertNoBannerSlotOverlap,
  expireOutdatedBannerBookings,
  normalizeBannerStartAndEnd,
} from '../helpers/banner-schedule.helper.js';

@Injectable()
export class BannersService {
  private readonly logger = new Logger(BannersService.name);

  constructor(
    @InjectRepository(BannerSlot)
    private readonly slotRepo: Repository<BannerSlot>,
    @InjectRepository(BannerBooking)
    private readonly bookingRepo: Repository<BannerBooking>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly configService: ConfigService,
    private readonly notificationMailService: NotificationMailService,
  ) {}

  private buildPaymentInfo(booking: BannerBooking) {
    const bankId = this.configService.get<string>('VIETQR_BANK_ID', 'TPB');
    const accountNo = this.configService.get<string>('VIETQR_ACCOUNT_NO', '');
    const accountName = this.configService.get<string>(
      'VIETQR_ACCOUNT_NAME',
      '',
    );
    const amount = Number(booking.amount);
    const transferContent = booking.bookingCode.replace(/-/g, '');
    const qrUrl =
      accountNo.trim().length > 0
        ? `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNo)}-compact2.png?amount=${Math.round(amount)}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(accountName)}`
        : null;

    const remainingSeconds =
      booking.status === BannerBookingStatus.PENDING_PAYMENT &&
      booking.paymentExpiresAt
        ? Math.max(
            0,
            Math.floor(
              (new Date(booking.paymentExpiresAt).getTime() - Date.now()) /
                1000,
            ),
          )
        : 0;

    return {
      bankId,
      accountNo,
      accountName,
      amount,
      transferContent,
      qrUrl,
      remainingSeconds,
      expiresAt: booking.paymentExpiresAt,
    };
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async handleExpireBookingsCron() {
    try {
      await expireOutdatedBannerBookings(this.bookingRepo);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to expire banner bookings: ${reason}`);
    }
  }

  async getActiveHomeBanners() {
    await expireOutdatedBannerBookings(this.bookingRepo);
    const now = new Date();

    const active = await createBannerBookingListQuery(this.bookingRepo, false)
      .where('booking.status = :status', { status: BannerBookingStatus.ACTIVE })
      .andWhere('booking.startAt <= :now AND booking.endAt > :now', { now })
      .andWhere('event.status = :eventStatus', {
        eventStatus: EventStatus.PUBLISHED,
      })
      .andWhere('event.endTime > :now', { now })
      .orderBy('booking.slotNumber', 'ASC')
      .addOrderBy('booking.paidAt', 'ASC')
      .take(BANNER_SLOT_COUNT)
      .getMany();

    return active.map(serializeBannerBooking);
  }

  async getSlotsWithAvailability() {
    await expireOutdatedBannerBookings(this.bookingRepo);
    const now = new Date();

    const [slots, bookings] = await Promise.all([
      this.slotRepo.find({ order: { slotNumber: 'ASC' } }),
      this.bookingRepo.find({
        where: {
          status: In([
            BannerBookingStatus.PENDING_PAYMENT,
            BannerBookingStatus.ACTIVE,
          ]),
        },
        relations: { event: true },
        order: { startAt: 'ASC' },
      }),
    ]);

    const activeBySlot = new Map<number, BannerBooking[]>();
    for (const b of bookings) {
      if (new Date(b.endAt).getTime() <= now.getTime()) continue;
      const list = activeBySlot.get(b.slotNumber) ?? [];
      list.push(b);
      activeBySlot.set(b.slotNumber, list);
    }

    return slots.map((slot) => ({
      id: slot.id,
      slotNumber: slot.slotNumber,
      label: slot.label,
      pricePerWeek: Number(slot.pricePerWeek),
      updatedAt: slot.updatedAt,
      occupiedRanges: (activeBySlot.get(slot.slotNumber) ?? []).map((b) => ({
        bookingId: b.id,
        status: b.status,
        startAt: b.startAt,
        endAt: b.endAt,
        eventTitle: b.event?.title ?? null,
      })),
    }));
  }

  async createBooking(organizerId: number, dto: CreateBannerBookingDto) {
    await expireOutdatedBannerBookings(this.bookingRepo);

    const saved = await this.bookingRepo.manager.transaction(
      async (manager) => {
        const event = await manager.findOne(Event, {
          where: { id: dto.eventId },
        });
        if (!event) {
          throw new NotFoundException('Không tìm thấy sự kiện');
        }
        if (event.organizerId !== organizerId) {
          throw new ForbiddenException(
            'Bạn không có quyền đăng ký banner cho sự kiện này',
          );
        }
        if (event.status !== EventStatus.PUBLISHED) {
          throw new BadRequestException(
            'Chỉ có thể đăng ký banner cho sự kiện đã được duyệt đăng',
          );
        }
        if (new Date(event.endTime).getTime() <= Date.now()) {
          throw new BadRequestException(
            'Không thể đăng ký banner cho sự kiện đã kết thúc',
          );
        }

        const slot = await manager.findOne(BannerSlot, {
          where: { slotNumber: dto.slotNumber },
        });
        if (!slot) {
          throw new NotFoundException('Vị trí banner không hợp lệ');
        }

        const { startAt, endAt } = normalizeBannerStartAndEnd(
          dto.startDate,
          new Date(event.endTime),
        );

        const existingEventBooking = await manager.findOne(BannerBooking, {
          where: {
            eventId: event.id,
            status: In([
              BannerBookingStatus.PENDING_APPROVAL,
              BannerBookingStatus.PENDING_PAYMENT,
              BannerBookingStatus.ACTIVE,
            ]),
          },
        });
        if (existingEventBooking) {
          throw new ConflictException(
            'Sự kiện này đã có một đăng ký banner đang chờ xử lý hoặc đang hiển thị',
          );
        }

        await assertNoBannerSlotOverlap(manager, dto.slotNumber, startAt, endAt);

        const booking = manager.create(BannerBooking, {
          bookingCode: generateDatedCode(BANNER_BOOKING_CODE_PREFIX),
          eventId: event.id,
          organizerId,
          slotNumber: dto.slotNumber,
          amount: Number(slot.pricePerWeek).toFixed(2),
          startAt,
          endAt,
          status: BannerBookingStatus.PENDING_APPROVAL,
          paymentExpiresAt: null,
          paidAt: null,
          paymentRef: null,
          approvedBy: null,
          rejectionReason: null,
        });

        return manager.save(BannerBooking, booking);
      },
    );

    const detail = await this.getOrganizerBookingDetail(organizerId, saved.id);
    return {
      message: 'Đã gửi yêu cầu đăng ký banner, vui lòng chờ Admin xét duyệt',
      booking: detail,
    };
  }

  async getOrganizerBookings(
    organizerId: number,
    query: GetBannerBookingsQueryDto,
  ) {
    await expireOutdatedBannerBookings(this.bookingRepo);
    const qb = createBannerBookingListQuery(this.bookingRepo, false).where(
      'booking.organizerId = :organizerId',
      { organizerId },
    );
    applyBannerGroupAndSearchFilters(qb, query, false);

    const result = await paginateQuery(
      qb,
      query,
      BANNER_SORT_COLUMNS,
      'booking.createdAt',
      'DESC',
    );
    return {
      data: result.data.map(serializeBannerBooking),
      meta: result.meta,
    };
  }

  async getOrganizerBookingDetail(organizerId: number, id: number) {
    await expireOutdatedBannerBookings(this.bookingRepo);
    const booking = await createBannerBookingListQuery(this.bookingRepo, false)
      .where('booking.id = :id', { id })
      .getOne();

    if (!booking) {
      throw new NotFoundException('Không tìm thấy yêu cầu banner');
    }
    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException('Bạn không có quyền xem đăng ký banner này');
    }

    return {
      ...serializeBannerBooking(booking),
      payment:
        booking.status === BannerBookingStatus.PENDING_PAYMENT
          ? this.buildPaymentInfo(booking)
          : null,
    };
  }

  async cancelBooking(organizerId: number, id: number) {
    const saved = await this.bookingRepo.manager.transaction(
      async (manager) => {
        const booking = await manager.findOne(BannerBooking, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!booking) {
          throw new NotFoundException('Không tìm thấy yêu cầu banner');
        }
        if (booking.organizerId !== organizerId) {
          throw new ForbiddenException(
            'Bạn không có quyền hủy đăng ký banner này',
          );
        }
        if (
          booking.status !== BannerBookingStatus.PENDING_APPROVAL &&
          booking.status !== BannerBookingStatus.PENDING_PAYMENT
        ) {
          throw new BadRequestException(
            'Chỉ có thể hủy đăng ký khi đang chờ duyệt hoặc chờ thanh toán',
          );
        }

        booking.status = BannerBookingStatus.CANCELLED;
        booking.paymentExpiresAt = null;
        return manager.save(BannerBooking, booking);
      },
    );

    return {
      message: 'Đã hủy đăng ký banner',
      booking: serializeBannerBooking(saved),
    };
  }

  async getAdminSummary() {
    await expireOutdatedBannerBookings(this.bookingRepo);
    const now = new Date();

    const [
      activeSlotsCount,
      pendingApprovalCount,
      pendingPaymentCount,
      revenueRaw,
    ] = await Promise.all([
      this.bookingRepo
        .createQueryBuilder('booking')
        .where('booking.status = :active', {
          active: BannerBookingStatus.ACTIVE,
        })
        .andWhere('booking.startAt <= :now AND booking.endAt > :now', { now })
        .getCount(),
      this.bookingRepo.count({
        where: { status: BannerBookingStatus.PENDING_APPROVAL },
      }),
      this.bookingRepo.count({
        where: { status: BannerBookingStatus.PENDING_PAYMENT },
      }),
      this.bookingRepo
        .createQueryBuilder('booking')
        .select('COALESCE(SUM(booking.amount), 0)', 'total')
        .where('booking.paidAt IS NOT NULL')
        .getRawOne<{ total: string }>(),
    ]);

    return {
      activeSlotsCount,
      totalSlots: BANNER_SLOT_COUNT,
      pendingApprovalCount,
      pendingPaymentCount,
      totalBannerRevenue: Number(revenueRaw?.total ?? 0),
    };
  }

  async getAdminBookings(query: GetBannerBookingsQueryDto) {
    await expireOutdatedBannerBookings(this.bookingRepo);
    const qb = createBannerBookingListQuery(this.bookingRepo, true);
    applyBannerGroupAndSearchFilters(qb, query, true);

    const result = await paginateQuery(
      qb,
      query,
      BANNER_SORT_COLUMNS,
      'booking.createdAt',
      'DESC',
    );
    return {
      data: result.data.map(serializeBannerBooking),
      meta: result.meta,
    };
  }

  async getAdminBookingDetail(id: number) {
    await expireOutdatedBannerBookings(this.bookingRepo);
    const booking = await createBannerBookingListQuery(this.bookingRepo, true)
      .where('booking.id = :id', { id })
      .getOne();

    if (!booking) {
      throw new NotFoundException('Không tìm thấy yêu cầu banner');
    }

    return serializeBannerBooking(booking);
  }

  async reviewBooking(
    adminId: number,
    id: number,
    dto: ReviewBannerBookingDto,
  ) {
    await expireOutdatedBannerBookings(this.bookingRepo);

    const saved = await this.bookingRepo.manager.transaction(
      async (manager) => {
        const booking = await manager.findOne(BannerBooking, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!booking) {
          throw new NotFoundException('Không tìm thấy yêu cầu banner');
        }
        if (booking.status !== BannerBookingStatus.PENDING_APPROVAL) {
          throw new BadRequestException(
            'Yêu cầu này không ở trạng thái chờ duyệt',
          );
        }

        if (dto.approved) {
          const event = await manager.findOne(Event, {
            where: { id: booking.eventId },
          });
          if (
            !event ||
            event.status !== EventStatus.PUBLISHED ||
            new Date(event.endTime).getTime() <= Date.now()
          ) {
            throw new BadRequestException(
              'Sự kiện không còn đủ điều kiện hiển thị banner',
            );
          }

          const now = new Date();
          const currentStart = new Date(booking.startAt);
          const currentEnd = new Date(booking.endAt);
          const eventEnd = new Date(event.endTime);

          // Nếu Admin duyệt trễ sau ngày bắt đầu dự kiến, tự dời để BTC vẫn đủ 7 ngày
          let nextStart = currentStart;
          let nextEnd = currentEnd;
          if (currentStart.getTime() < now.getTime()) {
            const maxEnd = new Date(
              now.getTime() + BANNER_DURATION_DAYS * 86_400_000,
            );
            nextStart = now;
            nextEnd = eventEnd.getTime() < maxEnd.getTime() ? eventEnd : maxEnd;
          }

          await assertNoBannerSlotOverlap(
            manager,
            booking.slotNumber,
            nextStart,
            nextEnd,
            booking.id,
          );

          booking.startAt = nextStart;
          booking.endAt = nextEnd;
          booking.status = BannerBookingStatus.PENDING_PAYMENT;
          booking.approvedBy = adminId;
          booking.rejectionReason = null;
          booking.paymentExpiresAt = new Date(
            now.getTime() + BANNER_PAYMENT_HOLD_HOURS * 3_600_000,
          );
        } else {
          booking.status = BannerBookingStatus.REJECTED;
          booking.approvedBy = adminId;
          booking.rejectionReason = dto.rejectionReason!.trim();
          booking.paymentExpiresAt = null;
        }

        return manager.save(BannerBooking, booking);
      },
    );

    void this.notificationMailService.sendBannerDecisionEmail(
      saved.id,
      dto.approved,
      dto.rejectionReason,
    );

    const detail = await this.getAdminBookingDetail(saved.id);
    return {
      message: dto.approved
        ? 'Đã duyệt đăng ký banner và gửi email yêu cầu thanh toán cho Nhà tổ chức'
        : 'Đã từ chối đăng ký banner và gửi email thông báo cho Nhà tổ chức',
      booking: detail,
    };
  }

  async markBookingPaidByWebhook(
    normalizedCode: string,
    transferAmount: number,
    paymentRef: string,
  ) {
    return this.bookingRepo.manager.transaction(async (manager) => {
      const booking = await manager
        .createQueryBuilder(BannerBooking, 'booking')
        .setLock('pessimistic_write')
        .where("REPLACE(UPPER(booking.bookingCode), '-', '') = :code", {
          code: normalizedCode,
        })
        .getOne();

      if (!booking) {
        this.logger.warn(
          `SePay webhook: banner code "${normalizedCode}" not found in DB`,
        );
        return { success: true, message: 'Banner booking not found' };
      }

      if (booking.status === BannerBookingStatus.ACTIVE) {
        return { success: true, message: 'Already paid' };
      }

      if (booking.status !== BannerBookingStatus.PENDING_PAYMENT) {
        this.logger.warn(
          `SePay webhook: banner ${booking.bookingCode} has status ${booking.status}`,
        );
        return {
          success: true,
          message: `Banner booking status is ${booking.status}`,
        };
      }

      if (transferAmount < Number(booking.amount)) {
        this.logger.warn(
          `SePay webhook: insufficient amount for ${booking.bookingCode} (got ${transferAmount}, need ${Number(booking.amount)})`,
        );
        return { success: true, message: 'Transfer amount is insufficient' };
      }

      const now = new Date();
      // Nếu BTC thanh toán trễ sau ngày bắt đầu, tự dời đủ 7 ngày nếu không trùng lịch
      if (new Date(booking.startAt).getTime() < now.getTime()) {
        const event = await manager.findOne(Event, {
          where: { id: booking.eventId },
        });
        if (event && new Date(event.endTime).getTime() > now.getTime()) {
          const maxEnd = new Date(
            now.getTime() + BANNER_DURATION_DAYS * 86_400_000,
          );
          const candidateEnd =
            new Date(event.endTime).getTime() < maxEnd.getTime()
              ? new Date(event.endTime)
              : maxEnd;
          try {
            await assertNoBannerSlotOverlap(
              manager,
              booking.slotNumber,
              now,
              candidateEnd,
              booking.id,
            );
            booking.startAt = now;
            booking.endAt = candidateEnd;
          } catch {
            // Giữ lịch cũ đã được giữ chỗ nếu ngày dời mới trùng booking kế tiếp
          }
        }
      }

      booking.status = BannerBookingStatus.ACTIVE;
      booking.paidAt = now;
      booking.paymentRef = paymentRef || null;
      booking.paymentExpiresAt = null;
      await manager.save(BannerBooking, booking);

      this.logger.log(
        `SePay webhook: banner ${booking.bookingCode} marked ACTIVE (ref=${paymentRef})`,
      );
      return { success: true };
    });
  }
}
