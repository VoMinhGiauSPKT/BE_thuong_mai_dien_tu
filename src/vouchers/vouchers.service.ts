import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { paginateQuery, toLikePattern } from '../common/utils/query.util.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../dashboard/enums/security-event-type.enum.js';
import { SecurityLogService } from '../dashboard/security-log.service.js';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import {
  CreateOrganizerVoucherDto,
  CreatePlatformVoucherDto,
} from './dto/create-voucher.dto.js';
import { GetVouchersQueryDto } from './dto/get-vouchers-query.dto.js';
import { LockVoucherDto } from './dto/lock-voucher.dto.js';
import { PreviewVoucherDto } from './dto/preview-voucher.dto.js';
import { UpdateVoucherDto } from './dto/update-voucher.dto.js';
import { VoucherUsage } from './entities/voucher-usage.entity.js';
import { Voucher } from './entities/voucher.entity.js';
import { VoucherDiscountType } from './enums/voucher-discount-type.enum.js';
import { VoucherIssuerType } from './enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from './enums/voucher-status.enum.js';
import { VoucherUsageStatus } from './enums/voucher-usage-status.enum.js';
import { VoucherVisibility } from './enums/voucher-visibility.enum.js';
import {
  MAX_ORGANIZER_DISCOUNT_PERCENT,
  MAX_PLATFORM_DISCOUNT_PERCENT,
  VOUCHER_SORT_COLUMNS,
} from './vouchers.constants.js';
import {
  calculateEstimatedMaxBudget,
  calculateOrderVoucherPricing,
  normalizeVoucherCode,
  resolveOrganizerVoucherStatusOnCreate,
  resolveOrganizerVoucherStatusOnUpdate,
  type VoucherPricingResult,
} from './vouchers.pricing.js';

export interface ReservedOrderVoucherResult {
  voucher: Voucher;
  pricing: VoucherPricingResult;
}

@Injectable()
export class VouchersService {
  constructor(
    @InjectRepository(Voucher)
    private readonly voucherRepo: Repository<Voucher>,
    @InjectRepository(VoucherUsage)
    private readonly usageRepo: Repository<VoucherUsage>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(TicketTier)
    private readonly tierRepo: Repository<TicketTier>,
    private readonly securityLogService: SecurityLogService,
  ) {}

  private logVoucherAbuse(
    detail: string,
    voucherCode: string,
    userId?: number,
    severity: SecurityLogSeverity = SecurityLogSeverity.WARNING,
  ): void {
    void this.securityLogService.logEvent({
      eventType: SecurityEventType.VOUCHER_ABUSE,
      severity,
      userId: userId ?? null,
      targetCode: voucherCode,
      detail,
    });
  }

  private assertValidDateRange(startAt: Date, endAt: Date): void {
    if (
      !(startAt instanceof Date) ||
      !(endAt instanceof Date) ||
      Number.isNaN(startAt.getTime()) ||
      Number.isNaN(endAt.getTime())
    ) {
      throw new BadRequestException('Thời gian hiệu lực voucher không hợp lệ');
    }
    if (startAt.getTime() >= endAt.getTime()) {
      throw new BadRequestException(
        'Thời gian kết thúc phải lớn hơn thời gian bắt đầu',
      );
    }
  }

  private async getMinPaidTierPrice(
    organizerId: number,
    eventId: number | null,
  ): Promise<number | null> {
    const qb = this.tierRepo
      .createQueryBuilder('tier')
      .innerJoin('tier.event', 'event')
      .where('event.organizerId = :organizerId', { organizerId })
      .andWhere('tier.price > 0')
      .select('MIN(tier.price)', 'minPrice');

    if (eventId !== null) {
      qb.andWhere('event.id = :eventId', { eventId });
    } else {
      qb.andWhere('event.status IN (:...statuses)', {
        statuses: [EventStatus.PUBLISHED, EventStatus.PENDING_APPROVAL],
      });
    }

    const raw = await qb.getRawOne<{ minPrice: string | null }>();
    if (!raw?.minPrice) return null;
    const parsed = Number(raw.minPrice);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  private async validateOrganizerRules(
    organizerId: number,
    input: {
      eventId: number | null;
      discountType: VoucherDiscountType;
      discountValue: number;
      maxDiscountAmount: number | null;
      startAt: Date;
      endAt: Date;
    },
  ): Promise<{ maxDiscountAmount: number | null }> {
    this.assertValidDateRange(input.startAt, input.endAt);

    if (input.eventId !== null) {
      const event = await this.eventRepo.findOne({
        where: { id: input.eventId },
        select: {
          id: true,
          organizerId: true,
          status: true,
          endTime: true,
          title: true,
        },
      });
      if (!event) {
        throw new NotFoundException('Không tìm thấy sự kiện');
      }
      if (event.organizerId !== organizerId) {
        throw new ForbiddenException(
          'Bạn không có quyền tạo voucher cho sự kiện này',
        );
      }
      if (
        event.status === EventStatus.COMPLETED ||
        event.status === EventStatus.REJECTED
      ) {
        throw new BadRequestException(
          'Không thể tạo voucher cho sự kiện đã kết thúc hoặc bị từ chối',
        );
      }
      if (input.endAt.getTime() > new Date(event.endTime).getTime()) {
        throw new BadRequestException(
          'Thời gian kết thúc voucher không được vượt quá thời gian kết thúc sự kiện',
        );
      }
    }

    if (input.discountType === VoucherDiscountType.PERCENT) {
      if (input.discountValue > MAX_ORGANIZER_DISCOUNT_PERCENT) {
        throw new BadRequestException(
          `Không thể giảm quá ${MAX_ORGANIZER_DISCOUNT_PERCENT}% theo Nghị định 81/2018/NĐ-CP và quy định chống lách phí sàn`,
        );
      }
      if (!input.maxDiscountAmount || input.maxDiscountAmount <= 0) {
        throw new BadRequestException(
          'Voucher giảm theo phần trăm bắt buộc nhập mức giảm tối đa',
        );
      }
      return { maxDiscountAmount: Math.round(input.maxDiscountAmount) };
    }

    const minPaidPrice = await this.getMinPaidTierPrice(
      organizerId,
      input.eventId,
    );
    if (minPaidPrice === null) {
      throw new BadRequestException(
        'Sự kiện chưa có hạng vé trả phí (> 0 ₫) để áp dụng voucher giảm cố định',
      );
    }

    const maxAllowedFixed = Math.floor(
      (minPaidPrice * MAX_ORGANIZER_DISCOUNT_PERCENT) / 100,
    );
    if (input.discountValue > maxAllowedFixed) {
      throw new BadRequestException(
        `Mức giảm cố định tối đa ${maxAllowedFixed.toLocaleString('vi-VN')} ₫ (50% giá vé thấp nhất ${minPaidPrice.toLocaleString('vi-VN')} ₫) theo Nghị định 81/2018/NĐ-CP và quy định sàn`,
      );
    }

    return { maxDiscountAmount: null };
  }

  private async validatePlatformRules(input: {
    eventId: number | null;
    categoryId: number | null;
    discountType: VoucherDiscountType;
    discountValue: number;
    maxDiscountAmount: number | null;
    startAt: Date;
    endAt: Date;
  }): Promise<{ maxDiscountAmount: number | null }> {
    this.assertValidDateRange(input.startAt, input.endAt);

    if (input.eventId !== null) {
      const event = await this.eventRepo.findOne({
        where: { id: input.eventId },
        select: { id: true },
      });
      if (!event) {
        throw new NotFoundException('Không tìm thấy sự kiện áp dụng');
      }
    }

    if (input.categoryId !== null) {
      const category = await this.categoryRepo.findOne({
        where: { id: input.categoryId },
        select: { id: true },
      });
      if (!category) {
        throw new NotFoundException('Không tìm thấy danh mục áp dụng');
      }
    }

    if (input.discountType === VoucherDiscountType.PERCENT) {
      if (input.discountValue > MAX_PLATFORM_DISCOUNT_PERCENT) {
        throw new BadRequestException(
          `Tỷ lệ giảm tối đa là ${MAX_PLATFORM_DISCOUNT_PERCENT}%`,
        );
      }
      if (!input.maxDiscountAmount || input.maxDiscountAmount <= 0) {
        throw new BadRequestException(
          'Voucher giảm theo phần trăm bắt buộc nhập mức giảm tối đa',
        );
      }
      return { maxDiscountAmount: Math.round(input.maxDiscountAmount) };
    }

    return { maxDiscountAmount: null };
  }

  private formatVoucher(
    voucher: Voucher,
    stats?: { paidUsageCount: number; totalDiscountGranted: number },
  ) {
    const now = Date.now();
    return Object.assign(voucher, {
      estimatedMaxBudget: calculateEstimatedMaxBudget({
        discountType: voucher.discountType,
        discountValue: Number(voucher.discountValue),
        maxDiscountAmount:
          voucher.maxDiscountAmount !== null
            ? Number(voucher.maxDiscountAmount)
            : null,
        usageLimit: voucher.usageLimit,
      }),
      isExpired: new Date(voucher.endAt).getTime() < now,
      isUpcoming: new Date(voucher.startAt).getTime() > now,
      paidUsageCount: stats?.paidUsageCount ?? 0,
      totalDiscountGranted: stats?.totalDiscountGranted ?? 0,
    });
  }

  private async loadUsageStatsMap(
    voucherIds: number[],
  ): Promise<Map<number, { paidUsageCount: number; totalDiscountGranted: number }>> {
    if (voucherIds.length === 0) return new Map();

    const rows = await this.usageRepo
      .createQueryBuilder('usage')
      .select('usage.voucherId', 'voucherId')
      .addSelect('COUNT(usage.id)', 'paidUsageCount')
      .addSelect('COALESCE(SUM(usage.discountAmount), 0)', 'totalDiscountGranted')
      .where('usage.voucherId IN (:...voucherIds)', { voucherIds })
      .andWhere('usage.status = :used', { used: VoucherUsageStatus.USED })
      .groupBy('usage.voucherId')
      .getRawMany<{
        voucherId: string;
        paidUsageCount: string;
        totalDiscountGranted: string;
      }>();

    return new Map(
      rows.map((row) => [
        Number(row.voucherId),
        {
          paidUsageCount: Number(row.paidUsageCount ?? 0),
          totalDiscountGranted: Number(row.totalDiscountGranted ?? 0),
        },
      ]),
    );
  }

  private createVoucherListQuery() {
    return this.voucherRepo
      .createQueryBuilder('voucher')
      .leftJoin('voucher.event', 'event')
      .addSelect(['event.id', 'event.title', 'event.slug'])
      .leftJoin('voucher.category', 'category')
      .addSelect(['category.id', 'category.name'])
      .leftJoin('voucher.organizer', 'organizer')
      .addSelect([
        'organizer.id',
        'organizer.fullName',
        'organizer.organizationName',
        'organizer.email',
      ]);
  }

  private assertVoucherScopeMatchesEvent(
    voucher: Voucher,
    event: Pick<Event, 'id' | 'organizerId' | 'categoryId'>,
  ): void {
    if (voucher.issuerType === VoucherIssuerType.ORGANIZER) {
      if (voucher.organizerId !== event.organizerId) {
        throw new BadRequestException(
          'Mã giảm giá này không áp dụng cho sự kiện bạn đang chọn',
        );
      }
      if (voucher.eventId !== null && voucher.eventId !== event.id) {
        throw new BadRequestException(
          'Mã giảm giá này chỉ áp dụng cho sự kiện khác của Nhà tổ chức',
        );
      }
      return;
    }

    if (voucher.eventId !== null && voucher.eventId !== event.id) {
      throw new BadRequestException(
        'Mã giảm giá của Sàn chỉ áp dụng cho sự kiện được chỉ định',
      );
    }
    if (voucher.categoryId !== null && voucher.categoryId !== event.categoryId) {
      throw new BadRequestException(
        'Mã giảm giá của Sàn không áp dụng cho danh mục của sự kiện này',
      );
    }
  }

  private assertVoucherActiveAndInWindow(
    voucher: Voucher,
    userId?: number,
  ): void {
    if (voucher.status === VoucherStatus.LOCKED_BY_ADMIN) {
      this.logVoucherAbuse(
        `Người dùng thử áp mã đã bị Admin khóa: ${voucher.code}`,
        voucher.code,
        userId,
        SecurityLogSeverity.WARNING,
      );
      throw new BadRequestException('Mã giảm giá này hiện đã bị khóa');
    }

    if (voucher.status === VoucherStatus.PENDING_APPROVAL) {
      throw new BadRequestException('Mã giảm giá này đang chờ phê duyệt');
    }

    if (voucher.status === VoucherStatus.REJECTED) {
      throw new BadRequestException('Mã giảm giá này không hợp lệ');
    }

    if (voucher.status !== VoucherStatus.ACTIVE) {
      throw new BadRequestException('Mã giảm giá hiện đang tạm dừng');
    }

    const now = Date.now();
    if (now < new Date(voucher.startAt).getTime()) {
      throw new BadRequestException('Mã giảm giá chưa đến thời gian áp dụng');
    }
    if (now > new Date(voucher.endAt).getTime()) {
      throw new BadRequestException('Mã giảm giá đã hết hạn sử dụng');
    }
    if (voucher.usedCount >= voucher.usageLimit) {
      throw new BadRequestException('Mã giảm giá đã hết lượt sử dụng');
    }
  }

  // ==================== ORGANIZER APIs ====================

  async getOrganizerEventsSummary(organizerId: number) {
    const events = await this.eventRepo.find({
      where: {
        organizerId,
        status: In([EventStatus.PUBLISHED, EventStatus.PENDING_APPROVAL]),
      },
      select: {
        id: true,
        title: true,
        status: true,
        endTime: true,
      },
      order: { createdAt: 'DESC' },
    });

    if (events.length === 0) return [];

    const eventIds = events.map((ev) => ev.id);
    const minPriceRows = await this.tierRepo
      .createQueryBuilder('tier')
      .select('tier.eventId', 'eventId')
      .addSelect('MIN(tier.price)', 'minPaidPrice')
      .where('tier.eventId IN (:...eventIds)', { eventIds })
      .andWhere('tier.price > 0')
      .groupBy('tier.eventId')
      .getRawMany<{ eventId: string; minPaidPrice: string }>();

    const minPriceMap = new Map(
      minPriceRows.map((row) => [Number(row.eventId), Number(row.minPaidPrice)]),
    );

    return events.map((ev) => {
      const minPaidPrice = minPriceMap.get(ev.id) ?? null;
      return {
        id: ev.id,
        title: ev.title,
        status: ev.status,
        endTime: ev.endTime,
        minPaidPrice,
        maxFixedDiscountAllowed:
          minPaidPrice !== null
            ? Math.floor((minPaidPrice * MAX_ORGANIZER_DISCOUNT_PERCENT) / 100)
            : null,
      };
    });
  }

  async createOrganizerVoucher(
    organizerId: number,
    dto: CreateOrganizerVoucherDto,
  ) {
    const eventId = dto.eventId ?? null;
    const { maxDiscountAmount } = await this.validateOrganizerRules(
      organizerId,
      {
        eventId,
        discountType: dto.discountType,
        discountValue: dto.discountValue,
        maxDiscountAmount: dto.maxDiscountAmount ?? null,
        startAt: dto.startAt,
        endAt: dto.endAt,
      },
    );

    const visibility = dto.visibility ?? VoucherVisibility.PUBLIC;
    const initialStatus = resolveOrganizerVoucherStatusOnCreate(visibility);

    const voucher = this.voucherRepo.create({
      code: normalizeVoucherCode(dto.code),
      name: dto.name,
      issuerType: VoucherIssuerType.ORGANIZER,
      organizerId,
      eventId,
      categoryId: null,
      discountType: dto.discountType,
      discountValue: Math.round(dto.discountValue),
      maxDiscountAmount,
      minOrderAmount: Math.round(dto.minOrderAmount ?? 0),
      usageLimit: dto.usageLimit,
      usedCount: 0,
      perUserLimit: dto.perUserLimit ?? 1,
      visibility,
      status: initialStatus,
      rejectionReason: null,
      pauseReason: null,
      pausedById: null,
      startAt: dto.startAt,
      endAt: dto.endAt,
      createdById: organizerId,
    });

    try {
      const saved = await this.voucherRepo.save(voucher);
      return {
        message:
          saved.status === VoucherStatus.PENDING_APPROVAL
            ? 'Đã gửi voucher công khai chờ Quản trị viên phê duyệt'
            : 'Tạo và kích hoạt voucher riêng tư thành công',
        voucher: this.formatVoucher(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          `Mã voucher "${voucher.code}" đã tồn tại trên hệ thống`,
        );
      }
      throw error;
    }
  }

  async getOrganizerVoucherById(organizerId: number, voucherId: number) {
    const voucher = await this.createVoucherListQuery()
      .where('voucher.id = :voucherId', { voucherId })
      .andWhere('voucher.issuerType = :issuerType', {
        issuerType: VoucherIssuerType.ORGANIZER,
      })
      .andWhere('voucher.organizerId = :organizerId', { organizerId })
      .getOne();

    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher của bạn');
    }

    const statsMap = await this.loadUsageStatsMap([voucher.id]);
    return this.formatVoucher(voucher, statsMap.get(voucher.id));
  }

  async getOrganizerVouchers(organizerId: number, query: GetVouchersQueryDto) {
    const qb = this.createVoucherListQuery()
      .where('voucher.issuerType = :issuerType', {
        issuerType: VoucherIssuerType.ORGANIZER,
      })
      .andWhere('voucher.organizerId = :organizerId', { organizerId });

    if (query.search) {
      qb.andWhere(
        '(voucher.code LIKE :pattern OR voucher.name LIKE :pattern)',
        { pattern: toLikePattern(query.search) },
      );
    }
    if (query.status?.length) {
      qb.andWhere('voucher.status IN (:...statuses)', {
        statuses: query.status,
      });
    }
    if (query.visibility) {
      qb.andWhere('voucher.visibility = :visibility', {
        visibility: query.visibility,
      });
    }
    if (query.eventId !== undefined) {
      qb.andWhere('voucher.eventId = :eventId', { eventId: query.eventId });
    }

    const paginated = await paginateQuery(
      qb,
      query,
      VOUCHER_SORT_COLUMNS,
      'voucher.createdAt',
      'DESC',
    );
    const statsMap = await this.loadUsageStatsMap(
      paginated.data.map((item) => item.id),
    );

    return {
      ...paginated,
      data: paginated.data.map((item) =>
        this.formatVoucher(item, statsMap.get(item.id)),
      ),
    };
  }

  async updateOrganizerVoucher(
    organizerId: number,
    voucherId: number,
    dto: UpdateVoucherDto,
  ) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (
      !voucher ||
      voucher.issuerType !== VoucherIssuerType.ORGANIZER ||
      voucher.organizerId !== organizerId
    ) {
      throw new NotFoundException('Không tìm thấy voucher của bạn');
    }

    if (voucher.status === VoucherStatus.LOCKED_BY_ADMIN) {
      throw new ForbiddenException(
        'Voucher này đã bị Quản trị viên tạm khóa, bạn không thể chỉnh sửa',
      );
    }

    if (voucher.usedCount > 0) {
      const immutableChanged =
        (dto.code !== undefined &&
          normalizeVoucherCode(dto.code) !== voucher.code) ||
        (dto.discountType !== undefined &&
          dto.discountType !== voucher.discountType) ||
        (dto.discountValue !== undefined &&
          Math.round(dto.discountValue) !== Number(voucher.discountValue)) ||
        (dto.maxDiscountAmount !== undefined &&
          (dto.maxDiscountAmount === null
            ? null
            : Math.round(dto.maxDiscountAmount)) !==
            (voucher.maxDiscountAmount === null
              ? null
              : Number(voucher.maxDiscountAmount))) ||
        (dto.eventId !== undefined && dto.eventId !== voucher.eventId);

      if (immutableChanged) {
        throw new BadRequestException(
          'Voucher đã có lượt sử dụng — chỉ được chỉnh sửa tên, chế độ hiển thị, tăng giới hạn lượt hoặc gia hạn thời gian',
        );
      }
      if (dto.usageLimit !== undefined && dto.usageLimit < voucher.usedCount) {
        throw new BadRequestException(
          `Giới hạn lượt sử dụng mới không được nhỏ hơn số lượt đã dùng (${voucher.usedCount})`,
        );
      }
    }

    const nextEventId =
      dto.eventId !== undefined ? dto.eventId : voucher.eventId;
    const nextDiscountType = dto.discountType ?? voucher.discountType;
    const nextDiscountValue =
      dto.discountValue !== undefined
        ? Math.round(dto.discountValue)
        : Number(voucher.discountValue);
    const nextMaxDiscountRaw =
      dto.maxDiscountAmount !== undefined
        ? dto.maxDiscountAmount
        : voucher.maxDiscountAmount;
    const nextStartAt = dto.startAt ?? new Date(voucher.startAt);
    const nextEndAt = dto.endAt ?? new Date(voucher.endAt);

    const { maxDiscountAmount } = await this.validateOrganizerRules(
      organizerId,
      {
        eventId: nextEventId,
        discountType: nextDiscountType,
        discountValue: nextDiscountValue,
        maxDiscountAmount: nextMaxDiscountRaw,
        startAt: nextStartAt,
        endAt: nextEndAt,
      },
    );

    const previousVisibility = voucher.visibility;
    const nextVisibility = dto.visibility ?? voucher.visibility;
    const nextStatus = resolveOrganizerVoucherStatusOnUpdate({
      previousVisibility,
      nextVisibility,
      currentStatus: voucher.status,
    });

    if (dto.code !== undefined) voucher.code = normalizeVoucherCode(dto.code);
    if (dto.name !== undefined) voucher.name = dto.name;
    voucher.eventId = nextEventId;
    voucher.discountType = nextDiscountType;
    voucher.discountValue = nextDiscountValue;
    voucher.maxDiscountAmount = maxDiscountAmount;
    if (dto.minOrderAmount !== undefined) {
      voucher.minOrderAmount = Math.round(dto.minOrderAmount);
    }
    if (dto.usageLimit !== undefined) voucher.usageLimit = dto.usageLimit;
    if (dto.perUserLimit !== undefined) voucher.perUserLimit = dto.perUserLimit;
    voucher.visibility = nextVisibility;
    voucher.status = nextStatus;
    if (nextStatus === VoucherStatus.PENDING_APPROVAL) {
      voucher.rejectionReason = null;
    }
    voucher.startAt = nextStartAt;
    voucher.endAt = nextEndAt;

    try {
      const saved = await this.voucherRepo.save(voucher);
      return {
        message:
          saved.status === VoucherStatus.PENDING_APPROVAL
            ? 'Đã cập nhật và gửi lại Quản trị viên phê duyệt'
            : 'Cập nhật voucher thành công',
        voucher: this.formatVoucher(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          `Mã voucher "${voucher.code}" đã tồn tại trên hệ thống`,
        );
      }
      throw error;
    }
  }

  async toggleOrganizerVoucherStatus(organizerId: number, voucherId: number) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (
      !voucher ||
      voucher.issuerType !== VoucherIssuerType.ORGANIZER ||
      voucher.organizerId !== organizerId
    ) {
      throw new NotFoundException('Không tìm thấy voucher của bạn');
    }

    if (voucher.status === VoucherStatus.LOCKED_BY_ADMIN) {
      throw new ForbiddenException(
        'Voucher này đã bị Quản trị viên tạm khóa, bạn không thể tự mở lại',
      );
    }

    if (
      voucher.status !== VoucherStatus.ACTIVE &&
      voucher.status !== VoucherStatus.PAUSED
    ) {
      throw new BadRequestException(
        'Chỉ có thể tạm dừng hoặc mở lại voucher đã được kích hoạt',
      );
    }

    voucher.status =
      voucher.status === VoucherStatus.ACTIVE
        ? VoucherStatus.PAUSED
        : VoucherStatus.ACTIVE;
    const saved = await this.voucherRepo.save(voucher);

    return {
      message:
        saved.status === VoucherStatus.ACTIVE
          ? 'Đã kích hoạt lại voucher'
          : 'Đã tạm dừng voucher',
      voucher: this.formatVoucher(saved),
    };
  }

  // ==================== ADMIN APIs ====================

  async createPlatformVoucher(adminId: number, dto: CreatePlatformVoucherDto) {
    const eventId = dto.eventId ?? null;
    const categoryId = dto.categoryId ?? null;
    const { maxDiscountAmount } = await this.validatePlatformRules({
      eventId,
      categoryId,
      discountType: dto.discountType,
      discountValue: dto.discountValue,
      maxDiscountAmount: dto.maxDiscountAmount ?? null,
      startAt: dto.startAt,
      endAt: dto.endAt,
    });

    const voucher = this.voucherRepo.create({
      code: normalizeVoucherCode(dto.code),
      name: dto.name,
      issuerType: VoucherIssuerType.PLATFORM,
      organizerId: null,
      eventId,
      categoryId,
      discountType: dto.discountType,
      discountValue: Math.round(dto.discountValue),
      maxDiscountAmount,
      minOrderAmount: Math.round(dto.minOrderAmount ?? 0),
      usageLimit: dto.usageLimit,
      usedCount: 0,
      perUserLimit: dto.perUserLimit ?? 1,
      visibility: dto.visibility ?? VoucherVisibility.PUBLIC,
      status: VoucherStatus.ACTIVE,
      pauseReason: null,
      pausedById: null,
      startAt: dto.startAt,
      endAt: dto.endAt,
      createdById: adminId,
    });

    try {
      const saved = await this.voucherRepo.save(voucher);
      return {
        message: 'Tạo voucher Sàn thành công',
        voucher: this.formatVoucher(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          `Mã voucher "${voucher.code}" đã tồn tại trên hệ thống`,
        );
      }
      throw error;
    }
  }

  async getAdminVoucherById(voucherId: number) {
    const voucher = await this.createVoucherListQuery()
      .where('voucher.id = :voucherId', { voucherId })
      .getOne();

    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }

    const statsMap = await this.loadUsageStatsMap([voucher.id]);
    return this.formatVoucher(voucher, statsMap.get(voucher.id));
  }

  async getAdminVouchers(query: GetVouchersQueryDto) {
    const qb = this.createVoucherListQuery();

    if (query.issuerType) {
      qb.andWhere('voucher.issuerType = :issuerType', {
        issuerType: query.issuerType,
      });
    }
    if (query.status?.length) {
      qb.andWhere('voucher.status IN (:...statuses)', {
        statuses: query.status,
      });
    }
    if (query.visibility) {
      qb.andWhere('voucher.visibility = :visibility', {
        visibility: query.visibility,
      });
    }
    if (query.eventId !== undefined) {
      qb.andWhere('voucher.eventId = :eventId', { eventId: query.eventId });
    }
    if (query.search) {
      qb.andWhere(
        '(voucher.code LIKE :pattern OR voucher.name LIKE :pattern OR organizer.organizationName LIKE :pattern OR organizer.fullName LIKE :pattern)',
        { pattern: toLikePattern(query.search) },
      );
    }

    const paginated = await paginateQuery(
      qb,
      query,
      VOUCHER_SORT_COLUMNS,
      'voucher.createdAt',
      'DESC',
    );
    const statsMap = await this.loadUsageStatsMap(
      paginated.data.map((item) => item.id),
    );

    return {
      ...paginated,
      data: paginated.data.map((item) =>
        this.formatVoucher(item, statsMap.get(item.id)),
      ),
    };
  }

  async updatePlatformVoucher(voucherId: number, dto: UpdateVoucherDto) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (!voucher || voucher.issuerType !== VoucherIssuerType.PLATFORM) {
      throw new NotFoundException('Không tìm thấy voucher Sàn');
    }

    if (voucher.usedCount > 0) {
      const immutableChanged =
        (dto.code !== undefined &&
          normalizeVoucherCode(dto.code) !== voucher.code) ||
        (dto.discountType !== undefined &&
          dto.discountType !== voucher.discountType) ||
        (dto.discountValue !== undefined &&
          Math.round(dto.discountValue) !== Number(voucher.discountValue)) ||
        (dto.maxDiscountAmount !== undefined &&
          (dto.maxDiscountAmount === null
            ? null
            : Math.round(dto.maxDiscountAmount)) !==
            (voucher.maxDiscountAmount === null
              ? null
              : Number(voucher.maxDiscountAmount))) ||
        (dto.eventId !== undefined && dto.eventId !== voucher.eventId) ||
        (dto.categoryId !== undefined && dto.categoryId !== voucher.categoryId);

      if (immutableChanged) {
        throw new BadRequestException(
          'Voucher đã có lượt sử dụng — chỉ được chỉnh sửa tên, chế độ hiển thị, tăng giới hạn lượt hoặc gia hạn thời gian',
        );
      }
      if (dto.usageLimit !== undefined && dto.usageLimit < voucher.usedCount) {
        throw new BadRequestException(
          `Giới hạn lượt sử dụng mới không được nhỏ hơn số lượt đã dùng (${voucher.usedCount})`,
        );
      }
    }

    const nextEventId =
      dto.eventId !== undefined ? dto.eventId : voucher.eventId;
    const nextCategoryId =
      dto.categoryId !== undefined ? dto.categoryId : voucher.categoryId;
    const nextDiscountType = dto.discountType ?? voucher.discountType;
    const nextDiscountValue =
      dto.discountValue !== undefined
        ? Math.round(dto.discountValue)
        : Number(voucher.discountValue);
    const nextMaxDiscountRaw =
      dto.maxDiscountAmount !== undefined
        ? dto.maxDiscountAmount
        : voucher.maxDiscountAmount;
    const nextStartAt = dto.startAt ?? new Date(voucher.startAt);
    const nextEndAt = dto.endAt ?? new Date(voucher.endAt);

    const { maxDiscountAmount } = await this.validatePlatformRules({
      eventId: nextEventId,
      categoryId: nextCategoryId,
      discountType: nextDiscountType,
      discountValue: nextDiscountValue,
      maxDiscountAmount: nextMaxDiscountRaw,
      startAt: nextStartAt,
      endAt: nextEndAt,
    });

    if (dto.code !== undefined) voucher.code = normalizeVoucherCode(dto.code);
    if (dto.name !== undefined) voucher.name = dto.name;
    voucher.eventId = nextEventId;
    voucher.categoryId = nextCategoryId;
    voucher.discountType = nextDiscountType;
    voucher.discountValue = nextDiscountValue;
    voucher.maxDiscountAmount = maxDiscountAmount;
    if (dto.minOrderAmount !== undefined) {
      voucher.minOrderAmount = Math.round(dto.minOrderAmount);
    }
    if (dto.usageLimit !== undefined) voucher.usageLimit = dto.usageLimit;
    if (dto.perUserLimit !== undefined) voucher.perUserLimit = dto.perUserLimit;
    if (dto.visibility !== undefined) voucher.visibility = dto.visibility;
    voucher.startAt = nextStartAt;
    voucher.endAt = nextEndAt;

    try {
      const saved = await this.voucherRepo.save(voucher);
      return {
        message: 'Cập nhật voucher Sàn thành công',
        voucher: this.formatVoucher(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          `Mã voucher "${voucher.code}" đã tồn tại trên hệ thống`,
        );
      }
      throw error;
    }
  }

  async approveVoucherByAdmin(voucherId: number) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }
    if (voucher.status !== VoucherStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        'Chỉ có thể phê duyệt voucher đang ở trạng thái chờ duyệt',
      );
    }

    voucher.status = VoucherStatus.ACTIVE;
    voucher.rejectionReason = null;
    voucher.pauseReason = null;
    voucher.pausedById = null;

    const saved = await this.voucherRepo.save(voucher);
    return {
      message: `Đã phê duyệt voucher "${saved.code}"`,
      voucher: this.formatVoucher(saved),
    };
  }

  async rejectVoucherByAdmin(
    adminId: number,
    voucherId: number,
    dto: LockVoucherDto,
  ) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }
    if (voucher.status !== VoucherStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        'Chỉ có thể từ chối voucher đang ở trạng thái chờ duyệt',
      );
    }

    voucher.status = VoucherStatus.REJECTED;
    voucher.rejectionReason = dto.reason;
    voucher.pausedById = adminId;

    const saved = await this.voucherRepo.save(voucher);
    return {
      message: `Đã từ chối voucher "${saved.code}"`,
      voucher: this.formatVoucher(saved),
    };
  }

  async lockVoucherByAdmin(
    adminId: number,
    voucherId: number,
    dto: LockVoucherDto,
  ) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }

    voucher.status =
      voucher.issuerType === VoucherIssuerType.ORGANIZER
        ? VoucherStatus.LOCKED_BY_ADMIN
        : VoucherStatus.PAUSED;
    voucher.pauseReason = dto.reason;
    voucher.pausedById = adminId;

    const saved = await this.voucherRepo.save(voucher);
    return {
      message:
        voucher.issuerType === VoucherIssuerType.ORGANIZER
          ? `Đã tạm khóa voucher "${saved.code}" của Nhà tổ chức`
          : `Đã tạm dừng voucher Sàn "${saved.code}"`,
      voucher: this.formatVoucher(saved),
    };
  }

  async unlockVoucherByAdmin(voucherId: number) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }

    voucher.status = VoucherStatus.ACTIVE;
    voucher.pauseReason = null;
    voucher.pausedById = null;

    const saved = await this.voucherRepo.save(voucher);
    return {
      message: `Đã mở lại voucher "${saved.code}"`,
      voucher: this.formatVoucher(saved),
    };
  }

  // ==================== PUBLIC / CUSTOMER APIs ====================

  async getAvailableVouchersForEvent(eventId: number) {
    const event = await this.eventRepo.findOne({
      where: { id: eventId },
      select: { id: true, organizerId: true, categoryId: true, status: true },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    const now = new Date();
    const candidates = await this.voucherRepo
      .createQueryBuilder('voucher')
      .where('voucher.status = :active', { active: VoucherStatus.ACTIVE })
      .andWhere('voucher.visibility = :publicVis', {
        publicVis: VoucherVisibility.PUBLIC,
      })
      .andWhere('voucher.startAt <= :now', { now })
      .andWhere('voucher.endAt >= :now', { now })
      .andWhere('voucher.usedCount < voucher.usageLimit')
      .andWhere(
        `(
          (voucher.issuerType = :orgType AND voucher.organizerId = :organizerId AND (voucher.eventId IS NULL OR voucher.eventId = :eventId))
          OR
          (voucher.issuerType = :platType AND (voucher.eventId IS NULL OR voucher.eventId = :eventId) AND (voucher.categoryId IS NULL OR voucher.categoryId = :categoryId))
        )`,
        {
          orgType: VoucherIssuerType.ORGANIZER,
          platType: VoucherIssuerType.PLATFORM,
          organizerId: event.organizerId,
          eventId: event.id,
          categoryId: event.categoryId,
        },
      )
      .orderBy('voucher.discountValue', 'DESC')
      .getMany();

    const formatted = candidates.map((item) => this.formatVoucher(item));
    return {
      organizerVouchers: formatted.filter(
        (v) => v.issuerType === VoucherIssuerType.ORGANIZER,
      ),
      platformVouchers: formatted.filter(
        (v) => v.issuerType === VoucherIssuerType.PLATFORM,
      ),
    };
  }

  async previewVoucher(dto: PreviewVoucherDto, userId?: number) {
    const event = await this.eventRepo.findOne({
      where: { id: dto.eventId },
      select: { id: true, organizerId: true, categoryId: true, status: true },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    const normalizedCode = normalizeVoucherCode(dto.voucherCode);
    const voucher = await this.voucherRepo.findOne({
      where: { code: normalizedCode },
    });
    if (!voucher) {
      this.logVoucherAbuse(
        `Người dùng nhập mã voucher không tồn tại: ${normalizedCode}`,
        normalizedCode,
        userId,
        SecurityLogSeverity.INFO,
      );
      throw new NotFoundException(`Mã giảm giá "${normalizedCode}" không tồn tại`);
    }

    this.assertVoucherActiveAndInWindow(voucher, userId);
    this.assertVoucherScopeMatchesEvent(voucher, event);

    if (userId) {
      const userUsedCount = await this.usageRepo.count({
        where: {
          voucherId: voucher.id,
          userId,
          status: In([VoucherUsageStatus.RESERVED, VoucherUsageStatus.USED]),
        },
      });
      if (userUsedCount >= voucher.perUserLimit) {
        throw new BadRequestException(
          `Bạn đã sử dụng hết giới hạn (${voucher.perUserLimit} lần) cho mã "${voucher.code}"`,
        );
      }
    }

    const pricing = calculateOrderVoucherPricing(dto.subtotalAmount, voucher);

    return {
      voucher: {
        id: voucher.id,
        code: voucher.code,
        name: voucher.name,
        issuerType: voucher.issuerType,
        discountType: voucher.discountType,
        discountValue: Number(voucher.discountValue),
        maxDiscountAmount:
          voucher.maxDiscountAmount !== null
            ? Number(voucher.maxDiscountAmount)
            : null,
        minOrderAmount: Number(voucher.minOrderAmount),
      },
      ...pricing,
    };
  }

  // ==================== INTERNAL ORDER TRANSACTION HELPERS ====================

  async reserveVoucherForOrder(
    manager: EntityManager,
    params: {
      userId: number;
      event: Pick<Event, 'id' | 'organizerId' | 'categoryId'>;
      subtotalAmount: number;
      voucherCode: string;
    },
  ): Promise<ReservedOrderVoucherResult> {
    const normalizedCode = normalizeVoucherCode(params.voucherCode);

    const voucher = await manager.findOne(Voucher, {
      where: { code: normalizedCode },
      lock: { mode: 'pessimistic_write' },
    });
    if (!voucher) {
      this.logVoucherAbuse(
        `Đặt đơn với mã voucher không tồn tại: ${normalizedCode}`,
        normalizedCode,
        params.userId,
        SecurityLogSeverity.INFO,
      );
      throw new NotFoundException(`Mã giảm giá "${normalizedCode}" không tồn tại`);
    }

    this.assertVoucherActiveAndInWindow(voucher, params.userId);
    this.assertVoucherScopeMatchesEvent(voucher, params.event);

    const userUsedCount = await manager.count(VoucherUsage, {
      where: {
        voucherId: voucher.id,
        userId: params.userId,
        status: In([VoucherUsageStatus.RESERVED, VoucherUsageStatus.USED]),
      },
    });
    if (userUsedCount >= voucher.perUserLimit) {
      this.logVoucherAbuse(
        `User #${params.userId} vượt giới hạn dùng mã ${voucher.code} (${userUsedCount}/${voucher.perUserLimit})`,
        voucher.code,
        params.userId,
        SecurityLogSeverity.WARNING,
      );
      throw new BadRequestException(
        `Bạn đã dùng hết giới hạn (${voucher.perUserLimit} lần) cho mã "${voucher.code}"`,
      );
    }

    const pricing = calculateOrderVoucherPricing(params.subtotalAmount, voucher);

    voucher.usedCount += 1;
    await manager.save(Voucher, voucher);

    return { voucher, pricing };
  }

  async createVoucherUsageRecord(
    manager: EntityManager,
    params: {
      voucher: Voucher;
      orderId: number;
      userId: number;
      discountAmount: number;
      immediatePaid: boolean;
    },
  ): Promise<void> {
    const usage = manager.create(VoucherUsage, {
      voucherId: params.voucher.id,
      orderId: params.orderId,
      userId: params.userId,
      issuerType: params.voucher.issuerType,
      discountAmount: params.discountAmount,
      status: params.immediatePaid
        ? VoucherUsageStatus.USED
        : VoucherUsageStatus.RESERVED,
    });
    await manager.save(VoucherUsage, usage);
  }

  async confirmOrderVoucher(
    manager: EntityManager,
    orderId: number,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(VoucherUsage)
      .set({ status: VoucherUsageStatus.USED })
      .where('orderId = :orderId', { orderId })
      .andWhere('status = :reserved', { reserved: VoucherUsageStatus.RESERVED })
      .execute();
  }

  async releaseOrderVoucher(
    manager: EntityManager,
    orderId: number,
  ): Promise<void> {
    const usage = await manager.findOne(VoucherUsage, {
      where: { orderId, status: VoucherUsageStatus.RESERVED },
      select: { id: true, voucherId: true },
    });
    if (!usage) return;

    const releaseResult = await manager
      .createQueryBuilder()
      .update(VoucherUsage)
      .set({ status: VoucherUsageStatus.RELEASED })
      .where('id = :id', { id: usage.id })
      .andWhere('status = :reserved', { reserved: VoucherUsageStatus.RESERVED })
      .execute();

    // Chỉ giảm used_count khi chính thao tác này vừa chuyển RESERVED -> RELEASED
    if (releaseResult.affected && releaseResult.affected > 0) {
      await manager
        .createQueryBuilder()
        .update(Voucher)
        .set({ usedCount: () => 'GREATEST(0, used_count - 1)' })
        .where('id = :voucherId', { voucherId: usage.voucherId })
        .execute();
    }
  }
}
