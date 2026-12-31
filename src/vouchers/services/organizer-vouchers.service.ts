import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { isDuplicateEntryError } from '../../common/utils/db-error.util.js';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { CreateOrganizerVoucherDto } from '../dto/create-voucher.dto.js';
import { GetVouchersQueryDto } from '../dto/get-vouchers-query.dto.js';
import { GetVoucherCodesQueryDto } from '../dto/get-voucher-codes-query.dto.js';
import { UpdateVoucherDto } from '../dto/update-voucher.dto.js';
import { Voucher } from '../entities/voucher.entity.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from '../enums/voucher-status.enum.js';
import { VoucherVisibility } from '../enums/voucher-visibility.enum.js';
import {
  MAX_CODES_PER_VOUCHER,
  MAX_ORGANIZER_DISCOUNT_PERCENT,
  VOUCHER_SORT_COLUMNS,
} from '../vouchers.constants.js';
import {
  normalizeVoucherCode,
  resolveOrganizerVoucherStatusOnCreate,
  resolveOrganizerVoucherStatusOnUpdate,
} from '../vouchers.pricing.js';
import { VoucherSupportService } from './voucher-support.service.js';

@Injectable()
export class OrganizerVouchersService {
  constructor(
    @InjectRepository(Voucher)
    private readonly voucherRepo: Repository<Voucher>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(TicketTier)
    private readonly tierRepo: Repository<TicketTier>,
    private readonly support: VoucherSupportService,
  ) {}

  async getEventsSummary(organizerId: number) {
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

  async create(organizerId: number, dto: CreateOrganizerVoucherDto) {
    const eventId = dto.eventId ?? null;
    const { maxDiscountAmount } = await this.support.validateOrganizerRules(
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
          await this.support.insertGeneratedCodes(
            manager,
            created,
            created.usageLimit,
          );
          return created;
        },
      );

      return {
        message:
          saved.status === VoucherStatus.PENDING_APPROVAL
            ? `Đã tạo ${saved.usageLimit} mã công khai và gửi chờ Quản trị viên phê duyệt`
            : `Đã tạo và kích hoạt ${saved.usageLimit} mã riêng tư thành công`,
        voucher: this.support.formatVoucher(saved),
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

  async getById(organizerId: number, voucherId: number) {
    const voucher = await this.support
      .createVoucherListQuery()
      .where('voucher.id = :voucherId', { voucherId })
      .andWhere('voucher.issuerType = :issuerType', {
        issuerType: VoucherIssuerType.ORGANIZER,
      })
      .andWhere('voucher.organizerId = :organizerId', { organizerId })
      .getOne();

    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher của bạn');
    }

    const statsMap = await this.support.loadUsageStatsMap([voucher.id]);
    return this.support.formatVoucher(voucher, statsMap.get(voucher.id));
  }

  async getCodes(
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

    return this.support.queryVoucherCodes(voucherId, query);
  }

  async getAll(organizerId: number, query: GetVouchersQueryDto) {
    const qb = this.support
      .createVoucherListQuery()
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
    const statsMap = await this.support.loadUsageStatsMap(
      paginated.data.map((item) => item.id),
    );

    return {
      ...paginated,
      data: paginated.data.map((item) =>
        this.support.formatVoucher(item, statsMap.get(item.id)),
      ),
    };
  }

  async update(organizerId: number, voucherId: number, dto: UpdateVoucherDto) {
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

    this.support.assertMutableVoucherFields(voucher, dto, false);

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

    const { maxDiscountAmount } = await this.support.validateOrganizerRules(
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
          await this.support.syncVoucherCodesOnUpdate(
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
        voucher: this.support.formatVoucher(saved),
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

  async toggleStatus(organizerId: number, voucherId: number) {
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
      voucher: this.support.formatVoucher(saved),
    };
  }
}
