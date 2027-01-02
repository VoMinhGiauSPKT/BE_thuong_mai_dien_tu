import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Mailer } from '@nestjs/mail';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { resolveEventSupportHotline } from '../../common/utils/hotline.util.js';
import { Order } from '../../orders/entities/order.entity.js';
import { OrderStatus } from '../../orders/enums/order-status.enum.js';
import {
  formatVnDateTime,
  getFrontendBaseUrl,
  isMockEmailAddress,
  resolveMailProvider,
} from '../utils/mail.util.js';
import { OrderConfirmationMail } from '../templates/order-confirmation.mail.js';

export { resolveMailProvider };

@Injectable()
export class OrderMailService {
  private readonly logger = new Logger(OrderMailService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly mailer: Mailer,
    private readonly configService: ConfigService,
  ) {}

  async sendOrderConfirmationEmail(
    orderId: number,
  ): Promise<{ sent: boolean; skipped?: boolean; reason?: string }> {
    try {
      const order = await this.orderRepo.findOne({
        where: { id: orderId },
        relations: {
          user: true,
          event: { organizer: true },
          items: true,
          tickets: { ticketTier: true },
        },
      });

      if (!order || order.status !== OrderStatus.PAID) {
        return { sent: false, skipped: true, reason: 'order_not_paid' };
      }

      const recipientEmail = order.user?.email?.trim();
      if (!recipientEmail) {
        return { sent: false, skipped: true, reason: 'missing_email' };
      }

      const provider = resolveMailProvider(this.configService);
      if (provider !== 'file' && isMockEmailAddress(recipientEmail)) {
        this.logger.log(
          `Skipped real email for mock address ${recipientEmail} (order=${order.orderCode})`,
        );
        return { sent: false, skipped: true, reason: 'mock_email' };
      }

      const frontendUrl = getFrontendBaseUrl(this.configService);
      const items = (order.items ?? []).map((item) => ({
        tierName: item.tierName,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        subtotal: Number(item.subtotal),
      }));
      const totalTickets =
        order.tickets?.length ||
        items.reduce((sum, item) => sum + item.quantity, 0);

      const subtotalAmount =
        Number(order.subtotalAmount) > 0
          ? Number(order.subtotalAmount)
          : Number(order.totalAmount);
      const discountAmount =
        Number(order.organizerDiscountAmount ?? 0) +
        Number(order.platformDiscountAmount ?? 0);

      await this.mailer.send(OrderConfirmationMail, {
        to: recipientEmail,
        idempotencyKey: `order-paid-${order.orderCode}`,
        data: {
          customerName: order.user.fullName || 'Quý khách',
          orderCode: order.orderCode,
          eventTitle: order.event.title,
          startTimeText: formatVnDateTime(new Date(order.event.startTime)),
          endTimeText: formatVnDateTime(new Date(order.event.endTime)),
          venueName: order.event.venueName,
          address: order.event.address,
          city: order.event.city,
          supportHotline: resolveEventSupportHotline(order.event),
          totalTickets,
          subtotalAmount,
          discountAmount,
          totalAmount: Number(order.totalAmount),
          voucherCode: order.voucherCode,
          paymentMethod: order.paymentMethod,
          ticketPageUrl: `${frontendUrl}/profile/tickets/${order.eventId}`,
          items,
        },
      });

      this.logger.log(
        `Order confirmation email sent for ${order.orderCode} via ${provider}`,
      );
      return { sent: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to send order confirmation email for orderId=${orderId}: ${reason}`,
      );
      return { sent: false, reason };
    }
  }
}
