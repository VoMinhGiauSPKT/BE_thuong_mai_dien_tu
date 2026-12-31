import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { SecurityLogSeverity } from '../../security-logs/enums/security-event-type.enum.js';
import { Event } from '../../events/entities/event.entity.js';
import { PreviewVoucherDto } from '../dto/preview-voucher.dto.js';
import { VoucherCode } from '../entities/voucher-code.entity.js';
import { Voucher } from '../entities/voucher.entity.js';
import { VoucherCodeStatus } from '../enums/voucher-code-status.enum.js';
import { VoucherIssuerType } from '../enums/voucher-issuer-type.enum.js';
import { VoucherStatus } from '../enums/voucher-status.enum.js';
import { VoucherVisibility } from '../enums/voucher-visibility.enum.js';
import {
  calculateOrderVoucherPricing,
  normalizeVoucherCode,
  type VoucherPricingResult,
} from '../vouchers.pricing.js';
import { VoucherSupportService } from './voucher-support.service.js';

export interface ReservedOrderVoucherResult {
  voucher: Voucher;
  voucherCodeEntity: VoucherCode;
  pricing: VoucherPricingResult;
}

@Injectable()
export class VoucherRedemptionService {
  constructor(
    @InjectRepository(Voucher)
    private readonly voucherRepo: Repository<Voucher>,
    @InjectRepository(VoucherCode)
    private readonly voucherCodeRepo: Repository<VoucherCode>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly support: VoucherSupportService,
  ) {}

  async getAvailableForEvent(eventId: number, userId?: number) {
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
      this.support.formatVoucher(item, undefined, {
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

  async preview(dto: PreviewVoucherDto, userId?: number) {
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
        this.support.logVoucherAbuse(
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

    this.support.assertVoucherActiveAndInWindow(voucher, userId, displayCode);
    this.support.assertVoucherScopeMatchesEvent(voucher, event);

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

  async reserveForOrder(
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
        this.support.logVoucherAbuse(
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
        this.support.logVoucherAbuse(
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

    this.support.assertVoucherActiveAndInWindow(
      voucher,
      params.userId,
      codeEntity.code,
    );
    this.support.assertVoucherScopeMatchesEvent(voucher, params.event);

    const alreadyUsedCampaign = await manager.count(VoucherCode, {
      where: {
        voucherId: voucher.id,
        userId: params.userId,
        status: In([VoucherCodeStatus.RESERVED, VoucherCodeStatus.USED]),
      },
    });
    if (alreadyUsedCampaign > 0) {
      this.support.logVoucherAbuse(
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

  async bindToOrder(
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

  async confirmForOrder(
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

  async releaseForOrder(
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
