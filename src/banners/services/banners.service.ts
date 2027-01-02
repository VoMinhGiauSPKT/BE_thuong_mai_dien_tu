import { randomBytes } from 'node:crypto';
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
import { Brackets, In, Repository, type EntityManager } from 'typeorm';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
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
import { CreateBannerBookingDto } from '../dto/create-banner-booking.dto.js';
import { GetBannerBookingsQueryDto } from '../dto/get-banner-bookings-query.dto.js';
import { ReviewBannerBookingDto } from '../dto/review-banner-booking.dto.js';
import { BannerBooking } from '../entities/banner-booking.entity.js';
import { BannerSlot } from '../entities/banner-slot.entity.js';
import { BannerBookingStatus } from '../enums/banner-booking-status.enum.js';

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

  private generateBookingCode(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    return `${BANNER_BOOKING_CODE_PREFIX}-${y}${m}${d}-${suffix}`;
  }

  private normalizeStartAndEnd(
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

    const effectiveStart =
      startAt.getTime() < now.getTime() ? now : startAt;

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

  private async expireOutdatedBookings(manager?: EntityManager) {
    const now = new Date();
    const repo = manager
      ? manager.getRepository(BannerBooking)
      : this.bookingRepo;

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
      .andWhere(
        '(event.status != :publishedStatus OR event.endTime <= :now)',
        {
          publishedStatus: EventStatus.PUBLISHED,
          now,
        },
      )
      .getMany();

    if (stalePending.length > 0) {
      await repo.update(
        { id: In(stalePending.map((b) => b.id)) },
        { status: BannerBookingStatus.EXPIRED },
      );
    }
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async handleExpireBookingsCron() {
    try {
      await this.expireOutdatedBookings();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to expire banner bookings: ${reason}`);
    }
  }

  private async assertNoSlotOverlap(
    manager: EntityManager,
    slotNumber: number,
    startAt: Date,
    endAt: Date,
    excludeBookingId?: number,
  ) {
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

  private serializeBooking(booking: BannerBooking) {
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

  private createListQuery(includeOrganizer: boolean) {
    const qb = this.bookingRepo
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

  private applyGroupAndSearchFilters(
    qb: ReturnType<BannersService['createListQuery']>,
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

  async getActiveHomeBanners() {
    await this.expireOutdatedBookings();
    const now = new Date();

    const active = await this.createListQuery(false)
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

    return active.map((b) => this.serializeBooking(b));
  }

  async getSlotsWithAvailability() {
    await this.expireOutdatedBookings();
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
    await this.expireOutdatedBookings();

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

        const now = new Date();
        if (new Date(event.endTime).getTime() <= now.getTime()) {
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

        const { startAt, endAt } = this.normalizeStartAndEnd(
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

        await this.assertNoSlotOverlap(manager, dto.slotNumber, startAt, endAt);

        const booking = manager.create(BannerBooking, {
          bookingCode: this.generateBookingCode(),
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
    await this.expireOutdatedBookings();
    const qb = this.createListQuery(false).where(
      'booking.organizerId = :organizerId',
      { organizerId },
    );
    this.applyGroupAndSearchFilters(qb, query, false);

    const result = await paginateQuery(
      qb,
      query,
      BANNER_SORT_COLUMNS,
      'booking.createdAt',
      'DESC',
    );
    return {
      data: result.data.map((b) => this.serializeBooking(b)),
      meta: result.meta,
    };
  }

  async getOrganizerBookingDetail(organizerId: number, id: number) {
    await this.expireOutdatedBookings();
    const booking = await this.createListQuery(false)
      .where('booking.id = :id', { id })
      .getOne();

    if (!booking) {
      throw new NotFoundException('Không tìm thấy yêu cầu banner');
    }
    if (booking.organizerId !== organizerId) {
      throw new ForbiddenException('Bạn không có quyền xem đăng ký banner này');
    }

    return {
      ...this.serializeBooking(booking),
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
      booking: this.serializeBooking(saved),
    };
  }

  async getAdminSummary() {
    await this.expireOutdatedBookings();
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
    await this.expireOutdatedBookings();
    const qb = this.createListQuery(true);
    this.applyGroupAndSearchFilters(qb, query, true);

    const result = await paginateQuery(
      qb,
      query,
      BANNER_SORT_COLUMNS,
      'booking.createdAt',
      'DESC',
    );
    return {
      data: result.data.map((b) => this.serializeBooking(b)),
      meta: result.meta,
    };
  }

  async getAdminBookingDetail(id: number) {
    await this.expireOutdatedBookings();
    const booking = await this.createListQuery(true)
      .where('booking.id = :id', { id })
      .getOne();

    if (!booking) {
      throw new NotFoundException('Không tìm thấy yêu cầu banner');
    }

    return this.serializeBooking(booking);
  }

  async reviewBooking(
    adminId: number,
    id: number,
    dto: ReviewBannerBookingDto,
  ) {
    await this.expireOutdatedBookings();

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

          // Nếu Admin duyệt trễ sau ngày bắt đầu dự kiến, tự dời để BTC vẫn đủ 7 ngày (tối đa tới khi sự kiện kết thúc)
          let nextStart = currentStart;
          let nextEnd = currentEnd;
          if (currentStart.getTime() < now.getTime()) {
            const maxEnd = new Date(
              now.getTime() + BANNER_DURATION_DAYS * 86_400_000,
            );
            nextStart = now;
            nextEnd =
              eventEnd.getTime() < maxEnd.getTime() ? eventEnd : maxEnd;
          }

          await this.assertNoSlotOverlap(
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
      // Nếu BTC thanh toán trễ sau ngày bắt đầu, tự dời đủ 7 ngày nếu không trùng slot và sự kiện chưa kết thúc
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
            await this.assertNoSlotOverlap(
              manager,
              booking.slotNumber,
              now,
              candidateEnd,
              booking.id,
            );
            booking.startAt = now;
            booking.endAt = candidateEnd;
          } catch {
            // Giữ lịch cũ đã được giữ chỗ nếu ngày dời mới trùng với booking kế tiếp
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
