import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AnalyticsService } from '../../analytics/services/analytics.service.js';
import { BANNER_CODE_PATTERN } from '../../banners/banners.constants.js';
import { BannersService } from '../../banners/services/banners.service.js';
import { OrderMailService } from '../../mail/services/order-mail.service.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../../security-logs/enums/security-event-type.enum.js';
import { SecurityLogService } from '../../security-logs/security-log.service.js';
import { OrderHoldService } from '../../redis/order-hold.service.js';
import { SepayWebhookDto } from '../dto/sepay-webhook.dto.js';
import { Order } from '../entities/order.entity.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import { VIETQR_PAYMENT_METHOD } from '../orders.constants.js';
import { OrderFulfillmentService } from './order-fulfillment.service.js';

const ORDER_CODE_PATTERN = /ORD\d{8}[A-F0-9]{6}/;

@Injectable()
export class OrderPaymentService {
  private readonly logger = new Logger(OrderPaymentService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly configService: ConfigService,
    private readonly orderHoldService: OrderHoldService,
    private readonly securityLogService: SecurityLogService,
    private readonly fulfillment: OrderFulfillmentService,
    private readonly analyticsService: AnalyticsService,
    private readonly bannersService: BannersService,
    private readonly orderMailService: OrderMailService,
  ) {}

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
    };
  }

  private extractCodeByPattern(
    payload: SepayWebhookDto,
    pattern: RegExp,
  ): string | null {
    const candidates = [payload.code, payload.content, payload.description];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const normalized = candidate.replace(/[-\s]/g, '').toUpperCase();
      const match = normalized.match(pattern);
      if (match) return match[0];
    }
    return null;
  }

  private extractOrderCode(payload: SepayWebhookDto): string | null {
    return this.extractCodeByPattern(payload, ORDER_CODE_PATTERN);
  }

  async handleSepayWebhook(
    authHeader: string | undefined,
    payload: SepayWebhookDto,
  ) {
    const expectedKey = this.configService.get<string>('SEPAY_API_KEY', '').trim();
    if (!expectedKey || authHeader !== `Apikey ${expectedKey}`) {
      this.logger.warn('SePay webhook rejected: invalid API key');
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

    const matchedCode = this.extractOrderCode(payload);
    if (!matchedCode) {
      const matchedBannerCode = this.extractCodeByPattern(
        payload,
        BANNER_CODE_PATTERN,
      );
      if (matchedBannerCode) {
        return this.bannersService.markBookingPaidByWebhook(
          matchedBannerCode,
          Number(payload.transferAmount ?? 0),
          String(payload.referenceCode || payload.id || ''),
        );
      }

      this.logger.warn(
        `SePay webhook: no order or banner code found in content="${payload.content ?? ''}" code="${payload.code ?? ''}"`,
      );
      return { success: true, message: 'Order not found' };
    }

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
          this.logger.warn(
            `SePay webhook: order code "${matchedCode}" not found in DB`,
          );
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
          this.logger.warn(
            `SePay webhook: order ${order.orderCode} has status ${order.status}`,
          );
          return {
            response: {
              success: true,
              message: `Order status is ${order.status}`,
            },
          };
        }

        const transferAmount = Number(payload.transferAmount ?? 0);
        if (transferAmount < Number(order.totalAmount)) {
          this.logger.warn(
            `SePay webhook: insufficient amount for ${order.orderCode} (got ${transferAmount}, need ${Number(order.totalAmount)})`,
          );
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

        this.logger.log(
          `SePay webhook: order ${fulfilled.order.orderCode} marked PAID (ref=${payload.referenceCode ?? payload.id ?? ''})`,
        );

        return {
          response: { success: true },
          orderId: fulfilled.order.id,
          eventId: fulfilled.order.eventId,
          trafficSource: fulfilled.order.trafficSource,
          utmSource: fulfilled.order.utmSource,
          utmMedium: fulfilled.order.utmMedium,
          utmCampaign: fulfilled.order.utmCampaign,
          sessionKey: fulfilled.order.sessionKey,
          orderCode: fulfilled.order.orderCode,
          tierIds: fulfilled.tierIds,
        };
      },
    );

    if (result.orderCode && result.tierIds && result.orderId) {
      await this.orderHoldService.releaseHolds(
        result.orderCode,
        result.tierIds,
      );
      void this.analyticsService.recordPurchaseEvent({
        orderId: result.orderId,
        eventId: result.eventId,
        trafficSource: result.trafficSource,
        utmSource: result.utmSource,
        utmMedium: result.utmMedium,
        utmCampaign: result.utmCampaign,
        sessionKey: result.sessionKey,
      });
      void this.orderMailService.sendOrderConfirmationEmail(result.orderId);
    }

    return result.response;
  }
}
