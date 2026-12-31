import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isDuplicateEntryError } from '../../common/utils/db-error.util.js';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import { CreatePlatformVoucherDto } from '../dto/create-voucher.dto.js';
import { GetVouchersQueryDto } from '../dto/get-vouchers-query.dto.js';
import { LockVoucherDto } from '../dto/lock-voucher.dto.js';
import { GetVoucherCodesQueryDto } from '../dto/get-voucher-codes-query.dto.js';
import { UpdateVoucherDto } from '../dto/update-voucher.dto.js';
import { Voucher } from '../entities/voucher.entity.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from '../enums/voucher-status.enum.js';
import { VoucherVisibility } from '../enums/voucher-visibility.enum.js';
import {
  MAX_CODES_PER_VOUCHER,
  VOUCHER_SORT_COLUMNS,
} from '../vouchers.constants.js';
import { normalizeVoucherCode } from '../vouchers.pricing.js';
import { VoucherSupportService } from './voucher-support.service.js';

@Injectable()
export class AdminVouchersService {
  constructor(
    @InjectRepository(Voucher)
    private readonly voucherRepo: Repository<Voucher>,
    private readonly support: VoucherSupportService,
  ) {}

  async createPlatform(adminId: number, dto: CreatePlatformVoucherDto) {
    const eventId = dto.eventId ?? null;
    const categoryId = dto.categoryId ?? null;
    const { maxDiscountAmount } = await this.support.validatePlatformRules({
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
          await this.support.insertGeneratedCodes(
            manager,
            created,
            created.usageLimit,
          );
          return created;
        },
      );

      return {
        message: `Tạo thành công ${saved.usageLimit} mã voucher Sàn`,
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

  async getById(voucherId: number) {
    const voucher = await this.support
      .createVoucherListQuery()
      .where('voucher.id = :voucherId', { voucherId })
      .getOne();

    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }

    const statsMap = await this.support.loadUsageStatsMap([voucher.id]);
    return this.support.formatVoucher(voucher, statsMap.get(voucher.id));
  }

  async getCodes(voucherId: number, query: GetVoucherCodesQueryDto) {
    const voucher = await this.voucherRepo.findOne({
      where: { id: voucherId },
      select: { id: true },
    });
    if (!voucher) {
      throw new NotFoundException('Không tìm thấy voucher');
    }

    return this.support.queryVoucherCodes(voucherId, query);
  }

  async getAll(query: GetVouchersQueryDto) {
    const qb = this.support.createVoucherListQuery();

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

  async updatePlatform(voucherId: number, dto: UpdateVoucherDto) {
    const voucher = await this.voucherRepo.findOne({ where: { id: voucherId } });
    if (!voucher || voucher.issuerType !== VoucherIssuerType.PLATFORM) {
      throw new NotFoundException('Không tìm thấy voucher Sàn');
    }

    this.support.assertMutableVoucherFields(voucher, dto, true);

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

    const { maxDiscountAmount } = await this.support.validatePlatformRules({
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
        message: 'Cập nhật voucher Sàn thành công',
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

  async approve(voucherId: number) {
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
      voucher: this.support.formatVoucher(saved),
    };
  }

  async reject(adminId: number, voucherId: number, dto: LockVoucherDto) {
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
      voucher: this.support.formatVoucher(saved),
    };
  }

  async lock(adminId: number, voucherId: number, dto: LockVoucherDto) {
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
      voucher: this.support.formatVoucher(saved),
    };
  }

  async unlock(voucherId: number) {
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
      voucher: this.support.formatVoucher(saved),
    };
  }
}
