import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Event } from '../events/entities/event.entity.js';
import { VoucherCode } from './entities/voucher-code.entity.js';
import {
  VoucherRedemptionService,
  type ReservedOrderVoucherResult,
} from './services/voucher-redemption.service.js';

@Injectable()
export class VouchersService {
  constructor(
    private readonly voucherRedemptionService: VoucherRedemptionService,
  ) {}

  reserveVoucherForOrder(
    manager: EntityManager,
    params: {
      userId: number;
      event: Pick<Event, 'id' | 'organizerId' | 'categoryId'>;
      subtotalAmount: number;
      voucherCode?: string;
      voucherId?: number;
    },
  ): Promise<ReservedOrderVoucherResult> {
    return this.voucherRedemptionService.reserveForOrder(manager, params);
  }

  bindVoucherCodeToOrder(
    manager: EntityManager,
    params: {
      voucherCodeEntity: VoucherCode;
      orderId: number;
      userId: number;
      discountAmount: number;
      immediatePaid: boolean;
    },
  ): Promise<void> {
    return this.voucherRedemptionService.bindToOrder(manager, params);
  }

  confirmOrderVoucher(manager: EntityManager, orderId: number): Promise<void> {
    return this.voucherRedemptionService.confirmForOrder(manager, orderId);
  }

  releaseOrderVoucher(manager: EntityManager, orderId: number): Promise<void> {
    return this.voucherRedemptionService.releaseForOrder(manager, orderId);
  }
}
