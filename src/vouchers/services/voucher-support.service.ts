import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Category } from '../../categories/entities/category.entity.js';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../../security-logs/enums/security-event-type.enum.js';
import { SecurityLogService } from '../../security-logs/security-log.service.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { GetVoucherCodesQueryDto } from '../dto/get-voucher-codes-query.dto.js';
import { UpdateVoucherDto } from '../dto/update-voucher.dto.js';
import { VoucherCode } from '../entities/voucher-code.entity.js';
import { Voucher } from '../entities/voucher.entity.js';
import { VoucherCodeStatus } from '../enums/voucher-code-status.enum.js';
import { VoucherDiscountType } from '../enums/voucher-discount-type.enum.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from '../enums/voucher-status.enum.js';
import {
  MAX_ORGANIZER_DISCOUNT_PERCENT,
  MAX_PLATFORM_DISCOUNT_PERCENT,
  VOUCHER_CODE_SORT_COLUMNS,
} from '../vouchers.constants.js';
import {
  calculateEstimatedMaxBudget,
  generateVoucherCodeStrings,
  normalizeVoucherCode,
} from '../vouchers.pricing.js';

@Injectable()
export class VoucherSupportService {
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

  logVoucherAbuse(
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

  assertValidDateRange(startAt: Date, endAt: Date): void {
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

  async validateOrganizerRules(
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

  async validatePlatformRules(input: {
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

  assertMutableVoucherFields(
    voucher: Voucher,
    dto: UpdateVoucherDto,
    includeCategory = false,
  ): void {
    if (voucher.usedCount <= 0) return;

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
      (includeCategory &&
        dto.categoryId !== undefined &&
        dto.categoryId !== voucher.categoryId);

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

  async insertGeneratedCodes(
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

  async syncVoucherCodesOnUpdate(
    manager: EntityManager,
    voucher: Voucher,
    previousCodePrefix: string,
    previousLimit: number,
  ): Promise<void> {
    const codePrefixChanged = voucher.code !== previousCodePrefix;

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

  formatVoucher(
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

  async loadUsageStatsMap(
    voucherIds: number[],
  ): Promise<
    Map<number, { paidUsageCount: number; totalDiscountGranted: number }>
  > {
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

  createVoucherListQuery() {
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

  assertVoucherScopeMatchesEvent(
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

  assertVoucherActiveAndInWindow(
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

  async queryVoucherCodes(voucherId: number, query: GetVoucherCodesQueryDto) {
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
}
