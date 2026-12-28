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
import {
  GetVoucherCodesQueryDto,
  PreviewVoucherDto,
} from './dto/preview-voucher.dto.js';
import { UpdateVoucherDto } from './dto/update-voucher.dto.js';
import { VoucherCode } from './entities/voucher-code.entity.js';
import { Voucher } from './entities/voucher.entity.js';
import { VoucherCodeStatus } from './enums/voucher-code-status.enum.js';
import { VoucherDiscountType } from './enums/voucher-discount-type.enum.js';
import { VoucherIssuerType } from './enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from './enums/voucher-status.enum.js';
import { VoucherVisibility } from './enums/voucher-visibility.enum.js';
import {
  MAX_CODES_PER_VOUCHER,
  MAX_ORGANIZER_DISCOUNT_PERCENT,
  MAX_PLATFORM_DISCOUNT_PERCENT,
  VOUCHER_CODE_SORT_COLUMNS,
  VOUCHER_SORT_COLUMNS,
} from './vouchers.constants.js';
import {
  calculateEstimatedMaxBudget,
  calculateOrderVoucherPricing,
  generateVoucherCodeStrings,
  normalizeVoucherCode,
  resolveOrganizerVoucherStatusOnCreate,
  resolveOrganizerVoucherStatusOnUpdate,
  type VoucherPricingResult,
} from './vouchers.pricing.js';

export interface ReservedOrderVoucherResult {
  voucher: Voucher;
  voucherCodeEntity: VoucherCode;
  pricing: VoucherPricingResult;
}

@Injectable()
export class VouchersService {
  constructor(
    @InjectRepository(Voucher)
    private readonly voucherRepo: Repository<Voucher>,
    @InjectRepository(VoucherCode)
    private readonly voucherCodeRepo: Repository<VoucherCode>,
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

  private async insertGeneratedCodes(
    manager: EntityManager,
    voucher: Voucher,
    count: number,
    forceSuffix = false,
  ): Promise<void> {
    if (count <= 0) return;

    const existingRows = await manager.find(VoucherCode, {
      where: { voucherId: voucher.id },
      select: { code: true },
    });
    const existingSet = new Set(existingRows.map((row) => row.code));
    const codes = generateVoucherCodeStrings(voucher.code, count, {
      forceSuffix,
      existingCodes: existingSet,
    });

    if (codes.length < count) {
      throw new ConflictException(
        'Không thể sinh đủ mã voucher duy nhất, vui lòng thử tiền tố khác',
      );
    }

    const entities = codes.map((code) =>
      manager.create(VoucherCode, {
        voucherId: voucher.id,
        code,
        status: VoucherCodeStatus.AVAILABLE,
        orderId: null,
        userId: null,
        issuerType: voucher.issuerType,
        discountAmount: 0,
        reservedAt: null,
        usedAt: null,
      }),
    );

    const chunkSize = 200;
    for (let i = 0; i < entities.length; i += chunkSize) {
      await manager.save(VoucherCode, entities.slice(i, i + chunkSize));
    }
  }

  private async syncVoucherCodesOnUpdate(
    manager: EntityManager,
    voucher: Voucher,
    previousCodePrefix: string,
    previousLimit: number,
  ): Promise<void> {
    const codePrefixChanged = voucher.code !== previousCodePrefix;

    // Nếu chưa có lượt dùng nào và đổi tiền tố mã -> sinh lại sạch toàn bộ lô mã mới
    if (codePrefixChanged && voucher.usedCount === 0) {
      await manager.delete(VoucherCode, {
        voucherId: voucher.id,
        status: VoucherCodeStatus.AVAILABLE,
      });
      await this.insertGeneratedCodes(manager, voucher, voucher.usageLimit);
      return;
    }

    if (voucher.usageLimit > previousLimit) {
      const delta = voucher.usageLimit - previousLimit;
      await this.insertGeneratedCodes(manager, voucher, delta, true);
      return;
    }

    if (voucher.usageLimit < previousLimit) {
      const toRemove = previousLimit - voucher.usageLimit;
      const removable = await manager.find(VoucherCode, {
        where: {
          voucherId: voucher.id,
          status: VoucherCodeStatus.AVAILABLE,
        },
        select: { id: true },
        order: { id: 'DESC' },
        take: toRemove,
      });

      if (removable.length < toRemove) {
        throw new BadRequestException(
          `Không thể giảm số lượng mã xuống dưới số mã đang giữ/đã dùng (${voucher.usedCount})`,
        );
      }

      if (removable.length > 0) {
        await manager.delete(
          VoucherCode,
          removable.map((item) => item.id),
        );
      }
    }
  }

  private formatVoucher(
    voucher: Voucher,
    stats?: { paidUsageCount: number; totalDiscountGranted: number },
    extra?: { usedByCurrentUser?: boolean },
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
      ...(extra?.usedByCurrentUser !== undefined
        ? { usedByCurrentUser: extra.usedByCurrentUser }
        : {}),
    });
  }

  private async loadUsageStatsMap(
    voucherIds: number[],
  ): Promise<Map<number, { paidUsageCount: number; totalDiscountGranted: number }>> {
    if (voucherIds.length === 0) return new Map();

    const rows = await this.voucherCodeRepo
      .createQueryBuilder('vc')
      .select('vc.voucherId', 'voucherId')
      .addSelect('COUNT(vc.id)', 'paidUsageCount')
      .addSelect('COALESCE(SUM(vc.discountAmount), 0)', 'totalDiscountGranted')
      .where('vc.voucherId IN (:...voucherIds)', { voucherIds })
      .andWhere('vc.status = :used', { used: VoucherCodeStatus.USED })
      .groupBy('vc.voucherId')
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
    codeLabel?: string,
  ): void {
    const targetCode = codeLabel ?? voucher.code;

    if (voucher.status === VoucherStatus.LOCKED_BY_ADMIN) {
      this.logVoucherAbuse(
        `Người dùng thử áp mã đã bị Admin khóa: ${targetCode}`,
        targetCode,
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
  }

  private async queryVoucherCodes(
    voucherId: number,
    query: GetVoucherCodesQueryDto,
  ) {
    const qb = this.voucherCodeRepo
      .createQueryBuilder('vc')
      .leftJoin('vc.user', 'user')
      .addSelect(['user.id', 'user.fullName', 'user.email'])
      .leftJoin('vc.order', 'order')
      .addSelect(['order.id', 'order.orderCode', 'order.status'])
      .where('vc.voucherId = :voucherId', { voucherId });

    if (query.status) {
      qb.andWhere('vc.status = :status', { status: query.status });
    }
    if (query.search) {
      qb.andWhere(
        '(vc.code LIKE :pattern OR user.email LIKE :pattern OR order.orderCode LIKE :pattern)',
        { pattern: toLikePattern(query.search) },
      );
    }

    return paginateQuery(
      qb,
      query,
      VOUCHER_CODE_SORT_COLUMNS,
      'vc.id',
      'ASC',
    );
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
    const normalizedPrefix = normalizeVoucherCode(dto.code);

    try {
      const saved = await this.voucherRepo.manager.transaction(
        async (manager) => {
          const voucher = manager.create(Voucher, {
            code: normalizedPrefix,
            name: dto.name,
            issuerType: VoucherIssuerType.ORGANIZER,
            organizerId,
            eventId,
            categoryId: null,
            discountType: dto.discountType,
            discountValue: Math.round(dto.discountValue),
            maxDiscountAmount,
            minOrderAmount: Math.round(dto.minOrderAmount ?? 0),
            usageLimit: Math.min(dto.usageLimit, MAX_CODES_PER_VOUCHER),
            usedCount: 0,
            perUserLimit: 1,
            visibility,
            status: initialStatus,
            rejectionReason: null,
            pauseReason: null,
            pausedById: null,
            startAt: dto.startAt,
            endAt: dto.endAt,
            createdById: organizerId,
          });
          const created = await manager.save(Voucher, voucher);
          await this.insertGeneratedCodes(manager, created, created.usageLimit);
          return created;
        },
      );

      return {
        message:
          saved.status === VoucherStatus.PENDING_APPROVAL
            ? `Đã tạo ${saved.usageLimit} mã công khai và gửi chờ Quản trị viên phê duyệt`
            : `Đã tạo và kích hoạt ${saved.usageLimit} mã riêng tư thành công`,
        voucher: this.formatVoucher(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          `Mã / tiền tố "${normalizedPrefix}" đã tồn tại trên hệ thống`,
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

  async getOrganizerVoucherCodes(
    organizerId: number,
    voucherId: number,
    query: GetVoucherCodesQueryDto,
  ) {
    const voucher = await this.voucherRepo.findOne({
      where: {
        id: voucherId,
        issuerType: VoucherIssuerType.ORGANIZER,
        organizerId,
      },
      select: { id: true },
    });
    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher của bạn');
    }

    return this.queryVoucherCodes(voucherId, query);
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
          'Voucher đã có mã được sử dụng — chỉ được sửa tên, hiển thị, số lượng mã hoặc thời gian',
        );
      }
      if (dto.usageLimit !== undefined && dto.usageLimit < voucher.usedCount) {
        throw new BadRequestException(
          `Số lượng mã mới không được nhỏ hơn số mã đang giữ/đã dùng (${voucher.usedCount})`,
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

    const previousCodePrefix = voucher.code;
    const previousLimit = voucher.usageLimit;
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
    if (dto.usageLimit !== undefined) {
      voucher.usageLimit = Math.min(dto.usageLimit, MAX_CODES_PER_VOUCHER);
    }
    voucher.perUserLimit = 1;
    voucher.visibility = nextVisibility;
    voucher.status = nextStatus;
    if (nextStatus === VoucherStatus.PENDING_APPROVAL) {
      voucher.rejectionReason = null;
    }
    voucher.startAt = nextStartAt;
    voucher.endAt = nextEndAt;

    try {
      const saved = await this.voucherRepo.manager.transaction(
        async (manager) => {
          const updated = await manager.save(Voucher, voucher);
          await this.syncVoucherCodesOnUpdate(
            manager,
            updated,
            previousCodePrefix,
            previousLimit,
          );
          return updated;
        },
      );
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
          `Mã / tiền tố "${voucher.code}" đã tồn tại trên hệ thống`,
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

    const normalizedPrefix = normalizeVoucherCode(dto.code);

    try {
      const saved = await this.voucherRepo.manager.transaction(
        async (manager) => {
          const voucher = manager.create(Voucher, {
            code: normalizedPrefix,
            name: dto.name,
            issuerType: VoucherIssuerType.PLATFORM,
            organizerId: null,
            eventId,
            categoryId,
            discountType: dto.discountType,
            discountValue: Math.round(dto.discountValue),
            maxDiscountAmount,
            minOrderAmount: Math.round(dto.minOrderAmount ?? 0),
            usageLimit: Math.min(dto.usageLimit, MAX_CODES_PER_VOUCHER),
            usedCount: 0,
            perUserLimit: 1,
            visibility: dto.visibility ?? VoucherVisibility.PUBLIC,
            status: VoucherStatus.ACTIVE,
            rejectionReason: null,
            pauseReason: null,
            pausedById: null,
            startAt: dto.startAt,
            endAt: dto.endAt,
            createdById: adminId,
          });
          const created = await manager.save(Voucher, voucher);
          await this.insertGeneratedCodes(manager, created, created.usageLimit);
          return created;
        },
      );

      return {
        message: `Tạo thành công ${saved.usageLimit} mã voucher Sàn`,
        voucher: this.formatVoucher(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          `Mã / tiền tố "${normalizedPrefix}" đã tồn tại trên hệ thống`,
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

  async getAdminVoucherCodes(
    voucherId: number,
    query: GetVoucherCodesQueryDto,
  ) {
    const voucher = await this.voucherRepo.findOne({
      where: { id: voucherId },
      select: { id: true },
    });
    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }

    return this.queryVoucherCodes(voucherId, query);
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
          'Voucher đã có mã được sử dụng — chỉ được sửa tên, hiển thị, số lượng mã hoặc thời gian',
        );
      }
      if (dto.usageLimit !== undefined && dto.usageLimit < voucher.usedCount) {
        throw new BadRequestException(
          `Số lượng mã mới không được nhỏ hơn số mã đang giữ/đã dùng (${voucher.usedCount})`,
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

    const previousCodePrefix = voucher.code;
    const previousLimit = voucher.usageLimit;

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
    if (dto.usageLimit !== undefined) {
      voucher.usageLimit = Math.min(dto.usageLimit, MAX_CODES_PER_VOUCHER);
    }
    voucher.perUserLimit = 1;
    if (dto.visibility !== undefined) voucher.visibility = dto.visibility;
    voucher.startAt = nextStartAt;
    voucher.endAt = nextEndAt;

    try {
      const saved = await this.voucherRepo.manager.transaction(
        async (manager) => {
          const updated = await manager.save(Voucher, voucher);
          await this.syncVoucherCodesOnUpdate(
            manager,
            updated,
            previousCodePrefix,
            previousLimit,
          );
          return updated;
        },
      );
      return {
        message: 'Cập nhật voucher Sàn thành công',
        voucher: this.formatVoucher(saved),
      };
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          `Mã / tiền tố "${voucher.code}" đã tồn tại trên hệ thống`,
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

  async getAvailableVouchersForEvent(eventId: number, userId?: number) {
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

    const usedVoucherIds = new Set<number>();
    if (userId && candidates.length > 0) {
      const userUsedRows = await this.voucherCodeRepo.find({
        where: {
          voucherId: In(candidates.map((c) => c.id)),
          userId,
          status: In([VoucherCodeStatus.RESERVED, VoucherCodeStatus.USED]),
        },
        select: { voucherId: true },
      });
      for (const row of userUsedRows) {
        usedVoucherIds.add(row.voucherId);
      }
    }

    const formatted = candidates.map((item) =>
      this.formatVoucher(item, undefined, {
        usedByCurrentUser: usedVoucherIds.has(item.id),
      }),
    );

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
    if (!dto.voucherCode && !dto.voucherId) {
      throw new BadRequestException('Vui lòng chọn hoặc nhập mã giảm giá');
    }

    const event = await this.eventRepo.findOne({
      where: { id: dto.eventId },
      select: { id: true, organizerId: true, categoryId: true, status: true },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    let voucher: Voucher | null = null;
    let displayCode = '';

    if (dto.voucherCode) {
      const normalizedCode = normalizeVoucherCode(dto.voucherCode);
      const codeEntity = await this.voucherCodeRepo.findOne({
        where: { code: normalizedCode },
        relations: { voucher: true },
      });

      if (!codeEntity || !codeEntity.voucher) {
        this.logVoucherAbuse(
          `Người dùng nhập mã voucher không tồn tại: ${normalizedCode}`,
          normalizedCode,
          userId,
          SecurityLogSeverity.INFO,
        );
        throw new NotFoundException(
          `Mã giảm giá "${normalizedCode}" không tồn tại`,
        );
      }

      if (codeEntity.status !== VoucherCodeStatus.AVAILABLE) {
        throw new BadRequestException(
          `Mã giảm giá "${normalizedCode}" đã được sử dụng`,
        );
      }

      voucher = codeEntity.voucher;
      displayCode = codeEntity.code;
    } else if (dto.voucherId) {
      voucher = await this.voucherRepo.findOne({
        where: { id: dto.voucherId },
      });
      if (!voucher) {
        throw new NotFoundException('Không tìm thấy chương trình ưu đãi');
      }
      if (voucher.visibility !== VoucherVisibility.PUBLIC) {
        throw new BadRequestException(
          'Ưu đãi riêng tư yêu cầu nhập chính xác mã giảm giá',
        );
      }
      const availableCount = await this.voucherCodeRepo.count({
        where: {
          voucherId: voucher.id,
          status: VoucherCodeStatus.AVAILABLE,
        },
      });
      if (availableCount <= 0) {
        throw new BadRequestException('Ưu đãi này đã hết mã khả dụng');
      }
      displayCode = voucher.code;
    }

    if (!voucher) {
      throw new NotFoundException('Không tìm thấy mã giảm giá');
    }

    this.assertVoucherActiveAndInWindow(voucher, userId, displayCode);
    this.assertVoucherScopeMatchesEvent(voucher, event);

    if (userId) {
      const alreadyUsedCampaign = await this.voucherCodeRepo.count({
        where: {
          voucherId: voucher.id,
          userId,
          status: In([VoucherCodeStatus.RESERVED, VoucherCodeStatus.USED]),
        },
      });
      if (alreadyUsedCampaign > 0) {
        throw new BadRequestException(
          'Tài khoản của bạn đã sử dụng ưu đãi này rồi',
        );
      }
    }

    const pricing = calculateOrderVoucherPricing(dto.subtotalAmount, voucher);

    return {
      voucher: {
        id: voucher.id,
        code: displayCode,
        isExactCode: Boolean(dto.voucherCode),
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
      voucherCode?: string;
      voucherId?: number;
    },
  ): Promise<ReservedOrderVoucherResult> {
    let codeEntity: VoucherCode | null = null;
    let voucher: Voucher | null = null;

    if (params.voucherCode) {
      const normalizedCode = normalizeVoucherCode(params.voucherCode);
      codeEntity = await manager.findOne(VoucherCode, {
        where: { code: normalizedCode },
        lock: { mode: 'pessimistic_write' },
      });

      if (!codeEntity) {
        this.logVoucherAbuse(
          `Đặt đơn với mã voucher không tồn tại: ${normalizedCode}`,
          normalizedCode,
          params.userId,
          SecurityLogSeverity.INFO,
        );
        throw new NotFoundException(
          `Mã giảm giá "${normalizedCode}" không tồn tại`,
        );
      }

      if (codeEntity.status !== VoucherCodeStatus.AVAILABLE) {
        this.logVoucherAbuse(
          `User #${params.userId} thử dùng lại mã đã có người sử dụng: ${normalizedCode}`,
          normalizedCode,
          params.userId,
          SecurityLogSeverity.WARNING,
        );
        throw new BadRequestException(
          `Mã giảm giá "${normalizedCode}" đã được sử dụng`,
        );
      }

      voucher = await manager.findOne(Voucher, {
        where: { id: codeEntity.voucherId },
        lock: { mode: 'pessimistic_write' },
      });
    } else if (params.voucherId) {
      voucher = await manager.findOne(Voucher, {
        where: { id: params.voucherId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!voucher) {
        throw new NotFoundException('Không tìm thấy chương trình ưu đãi');
      }
      if (voucher.visibility !== VoucherVisibility.PUBLIC) {
        throw new BadRequestException(
          'Ưu đãi riêng tư yêu cầu nhập chính xác mã giảm giá',
        );
      }

      // MySQL 8: SKIP LOCKED để nhiều khách đồng thời rút mã khác nhau mà không nghẽn/deadlock
      codeEntity = await manager
        .createQueryBuilder(VoucherCode, 'vc')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .where('vc.voucherId = :voucherId', { voucherId: voucher.id })
        .andWhere('vc.status = :available', {
          available: VoucherCodeStatus.AVAILABLE,
        })
        .orderBy('vc.id', 'ASC')
        .getOne();

      if (!codeEntity) {
        throw new BadRequestException('Ưu đãi này đã hết mã khả dụng');
      }
    }

    if (!voucher || !codeEntity) {
      throw new BadRequestException('Không thể áp dụng mã giảm giá');
    }

    this.assertVoucherActiveAndInWindow(voucher, params.userId, codeEntity.code);
    this.assertVoucherScopeMatchesEvent(voucher, params.event);

    const alreadyUsedCampaign = await manager.count(VoucherCode, {
      where: {
        voucherId: voucher.id,
        userId: params.userId,
        status: In([VoucherCodeStatus.RESERVED, VoucherCodeStatus.USED]),
      },
    });
    if (alreadyUsedCampaign > 0) {
      this.logVoucherAbuse(
        `User #${params.userId} thử áp lại ưu đãi đã sử dụng (${voucher.code})`,
        codeEntity.code,
        params.userId,
        SecurityLogSeverity.WARNING,
      );
      throw new BadRequestException(
        'Tài khoản của bạn đã sử dụng ưu đãi này rồi',
      );
    }

    const pricing = calculateOrderVoucherPricing(params.subtotalAmount, voucher);

    voucher.usedCount += 1;
    await manager.save(Voucher, voucher);

    return { voucher, voucherCodeEntity: codeEntity, pricing };
  }

  async bindVoucherCodeToOrder(
    manager: EntityManager,
    params: {
      voucherCodeEntity: VoucherCode;
      orderId: number;
      userId: number;
      discountAmount: number;
      immediatePaid: boolean;
    },
  ): Promise<void> {
    const now = new Date();
    const target = params.voucherCodeEntity;
    target.orderId = params.orderId;
    target.userId = params.userId;
    target.discountAmount = params.discountAmount;
    target.reservedAt = now;
    target.usedAt = params.immediatePaid ? now : null;
    target.status = params.immediatePaid
      ? VoucherCodeStatus.USED
      : VoucherCodeStatus.RESERVED;
    await manager.save(VoucherCode, target);
  }

  async confirmOrderVoucher(
    manager: EntityManager,
    orderId: number,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(VoucherCode)
      .set({
        status: VoucherCodeStatus.USED,
        usedAt: new Date(),
      })
      .where('orderId = :orderId', { orderId })
      .andWhere('status = :reserved', { reserved: VoucherCodeStatus.RESERVED })
      .execute();
  }

  async releaseOrderVoucher(
    manager: EntityManager,
    orderId: number,
  ): Promise<void> {
    const codeEntity = await manager.findOne(VoucherCode, {
      where: { orderId, status: VoucherCodeStatus.RESERVED },
      select: { id: true, voucherId: true },
    });
    if (!codeEntity) return;

    const releaseResult = await manager
      .createQueryBuilder()
      .update(VoucherCode)
      .set({
        status: VoucherCodeStatus.AVAILABLE,
        orderId: null,
        userId: null,
        discountAmount: 0,
        reservedAt: null,
      })
      .where('id = :id', { id: codeEntity.id })
      .andWhere('status = :reserved', { reserved: VoucherCodeStatus.RESERVED })
      .execute();

    if (releaseResult.affected && releaseResult.affected > 0) {
      await manager
        .createQueryBuilder()
        .update(Voucher)
        .set({ usedCount: () => 'GREATEST(0, used_count - 1)' })
        .where('id = :voucherId', { voucherId: codeEntity.voucherId })
        .execute();
    }
  }
}
