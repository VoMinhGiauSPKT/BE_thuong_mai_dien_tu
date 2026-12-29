import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../../dashboard/enums/security-event-type.enum.js';
import { SecurityLogService } from '../../dashboard/security-log.service.js';
import { OrderHoldService } from '../../redis/order-hold.service.js';
import { VouchersService } from '../../vouchers/vouchers.service.js';
import { SepayWebhookDto } from '../dto/sepay-webhook.dto.js';
import { Order } from '../entities/order.entity.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import {
  DEFAULT_PAYMENT_METHOD,
  VIETQR_PAYMENT_METHOD,
} from '../orders.constants.js';
import { OrderFulfillmentService } from './order-fulfillment.service.js';

@Injectable()
export class OrderPaymentService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly configService: ConfigService,
    private readonly orderHoldService: OrderHoldService,
    private readonly securityLogService: SecurityLogService,
    private readonly vouchersService: VouchersService,
    private readonly fulfillment: OrderFulfillmentService,
  ) {}

  async payMockOrder(orderCode: string, userId: number) {
    const normalizedCode = orderCode.trim();

    const txResult = await this.orderRepo.manager.transaction(
      async (manager) => {
        const order = await manager.findOne(Order, {
          where: { orderCode: normalizedCode },
          lock: { mode: 'pessimistic_write' },
        });
        if (!order) {
          throw new NotFoundException('Không tìm thấy đơn hàng');
        }
        if (order.userId !== userId) {
          throw new ForbiddenException('Bạn không có quyền thanh toán đơn này');
        }
        if (order.status !== OrderStatus.PENDING) {
          throw new BadRequestException(
            'Chỉ có thể thanh toán đơn hàng đang ở trạng thái chờ thanh toán',
          );
        }

        if (order.expiresAt && order.expiresAt.getTime() < Date.now()) {
          order.status = OrderStatus.CANCELLED;
          await manager.save(Order, order);
          await this.vouchersService.releaseOrderVoucher(manager, order.id);
          const tierIds = await this.fulfillment.getOrderTierIds(
            manager,
            order.id,
          );
          return {
            expired: true as const,
            order,
            tierIds,
          };
        }

        const fulfilled = await this.fulfillment.fulfillOrderPayment(
          manager,
          order,
          DEFAULT_PAYMENT_METHOD,
          `MOCK-${randomBytes(4).toString('hex').toUpperCase()}`,
        );

        return {
          expired: false as const,
          order: fulfilled.order,
          tierIds: fulfilled.tierIds,
        };
      },
    );

    await this.orderHoldService.releaseHolds(
      txResult.order.orderCode,
      txResult.tierIds,
    );

    if (txResult.expired) {
      throw new BadRequestException(
        'Đơn hàng đã hết hạn thanh toán, vui lòng đặt lại',
      );
    }

    const detail = await this.fulfillment
      .createOrderQuery()
      .leftJoinAndSelect('order.tickets', 'tickets')
      .where('order.id = :id', { id: txResult.order.id })
      .getOne();

    return {
      message: 'Thanh toán thành công và đã xuất vé QR',
      order: this.fulfillment.withRemainingSeconds(detail ?? txResult.order),
    };
  }

  async getPaymentInfo(orderCode: string, userId: number) {
    const order = await this.orderRepo.findOne({
      where: { orderCode: orderCode.trim() },
      select: {
        id: true,
        orderCode: true,
        userId: true,
        status: true,
        totalAmount: true,
        expiresAt: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Không tìm thấy đơn hàng');
    }
    if (order.userId !== userId) {
      throw new ForbiddenException(
        'Bạn không có quyền xem thông tin thanh toán đơn này',
      );
    }

    const bankId = this.configService.get<string>('VIETQR_BANK_ID', 'TPB');
    const accountNo = this.configService.get<string>('VIETQR_ACCOUNT_NO', '');
    const accountName = this.configService.get<string>(
      'VIETQR_ACCOUNT_NAME',
      '',
    );
    const enableMockPayment =
      this.configService.get<string>('ENABLE_MOCK_PAYMENT', 'false') === 'true';

    const amount = Math.round(Number(order.totalAmount));
    const transferContent = order.orderCode.replace(/-/g, '').toUpperCase();
    const qrUrl = `https://img.vietqr.io/image/${bankId}-${accountNo}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(accountName)}`;

    return {
      orderCode: order.orderCode,
      status: order.status,
      totalAmount: Number(order.totalAmount),
      expiresAt: order.expiresAt,
      remainingSeconds: this.fulfillment.computeRemainingSeconds(
        order.status,
        order.expiresAt,
      ),
      bankId,
      accountNo,
      accountName,
      transferContent,
      qrUrl,
      enableMockPayment,
    };
  }

  async handleSepayWebhook(
    authHeader: string | undefined,
    payload: SepayWebhookDto,
  ) {
    const expectedKey = this.configService.get<string>('SEPAY_API_KEY', '');
    if (!expectedKey || authHeader !== `Apikey ${expectedKey}`) {
      void this.securityLogService.logEvent({
        eventType: SecurityEventType.PAYMENT_FAILED,
        severity: SecurityLogSeverity.CRITICAL,
        detail: 'SePay Webhook bị từ chối do API Key không hợp lệ',
      });
      throw new UnauthorizedException('API Key không hợp lệ');
    }

    if (payload.transferType !== 'in') {
      return { success: true, message: 'Ignored outgoing transfer' };
    }

    const normalizedContent = (payload.content ?? '')
      .replace(/[-\s]/g, '')
      .toUpperCase();
    const match = normalizedContent.match(/ORD[A-Z0-9]+/);
    if (!match) {
      return { success: true, message: 'Order not found' };
    }

    const matchedCode = match[0];

    const result = await this.orderRepo.manager.transaction(
      async (manager) => {
        const order = await manager
          .createQueryBuilder(Order, 'order')
          .setLock('pessimistic_write')
          .where("REPLACE(UPPER(order.orderCode), '-', '') = :code", {
            code: matchedCode,
          })
          .getOne();

        if (!order) {
          return {
            response: { success: true, message: 'Order not found' },
          };
        }

        if (order.status === OrderStatus.PAID) {
          return {
            response: { success: true, message: 'Already paid' },
          };
        }

        if (order.status !== OrderStatus.PENDING) {
          return {
            response: {
              success: true,
              message: `Order status is ${order.status}`,
            },
          };
        }

        const transferAmount = Number(payload.transferAmount ?? 0);
        if (transferAmount < Number(order.totalAmount)) {
          void this.securityLogService.logEvent({
            eventType: SecurityEventType.PAYMENT_FAILED,
            severity: SecurityLogSeverity.WARNING,
            userId: order.userId,
            targetCode: order.orderCode,
            detail: `Chuyển khoản thiếu tiền cho đơn ${order.orderCode}: nhận ${transferAmount} / cần ${Number(order.totalAmount)}`,
          });
          return {
            response: {
              success: true,
              message: 'Transfer amount is insufficient',
            },
          };
        }

        const fulfilled = await this.fulfillment.fulfillOrderPayment(
          manager,
          order,
          VIETQR_PAYMENT_METHOD,
          String(payload.referenceCode || payload.id || ''),
        );

        return {
          response: { success: true },
          orderCode: fulfilled.order.orderCode,
          tierIds: fulfilled.tierIds,
        };
      },
    );

    if (result.orderCode && result.tierIds) {
      await this.orderHoldService.releaseHolds(
        result.orderCode,
        result.tierIds,
      );
    }

    return result.response;
  }
}
