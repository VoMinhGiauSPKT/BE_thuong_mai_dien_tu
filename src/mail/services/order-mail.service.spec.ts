import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { Mailer } from '@nestjs/mail';
import type { Repository } from 'typeorm';
import type { Order } from '../../orders/entities/order.entity.js';
import { OrderStatus } from '../../orders/enums/order-status.enum.js';
import { OrderMailService } from './order-mail.service.js';
import { OrderConfirmationMail } from '../templates/order-confirmation.mail.js';

function createConfig(overrides: Record<string, string> = {}) {
  return {
    get: vi.fn((key: string, fallback = '') => overrides[key] ?? fallback),
  } as unknown as ConfigService;
}

describe('OrderMailService', () => {
  it('skips sending when order is not PAID', async () => {
    const orderRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 1,
        orderCode: 'ORD-20270101-AAAAAA',
        status: OrderStatus.PENDING,
      }),
    };
    const mailer = { send: vi.fn() };
    const service = new OrderMailService(
      orderRepo as unknown as Repository<Order>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'file' }),
    );

    const res = await service.sendOrderConfirmationEmail(1);
    expect(res).toEqual({
      sent: false,
      skipped: true,
      reason: 'order_not_paid',
    });
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('skips mock @example.com emails on live mail providers', async () => {
    const orderRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 2,
        orderCode: 'ORD-20270101-BBBBBB',
        status: OrderStatus.PAID,
        user: { email: 'buyer@example.com', fullName: 'Test User' },
      }),
    };
    const mailer = { send: vi.fn() };
    const service = new OrderMailService(
      orderRepo as unknown as Repository<Order>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_test' }),
    );

    const res = await service.sendOrderConfirmationEmail(2);
    expect(res).toEqual({ sent: false, skipped: true, reason: 'mock_email' });
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('sends confirmation email with QR buffers for PAID order', async () => {
    const orderRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 3,
        orderCode: 'ORD-20270101-CCCCCC',
        status: OrderStatus.PAID,
        eventId: 10,
        subtotalAmount: 500000,
        organizerDiscountAmount: 50000,
        platformDiscountAmount: 0,
        totalAmount: 450000,
        voucherCode: 'SALE10',
        paymentMethod: 'VIETQR',
        user: { email: 'realuser@gmail.com', fullName: 'Nguyen Van A' },
        event: {
          title: 'Concert 2027',
          startTime: new Date('2027-02-01T12:00:00Z'),
          endTime: new Date('2027-02-01T15:00:00Z'),
          venueName: 'Sala',
          address: '10 Mai Chi Tho',
          city: 'TP. Hồ Chí Minh',
          hotline: '1900 9999',
          organizer: { phone: '0909000111' },
        },
        items: [
          {
            tierName: 'VIP',
            quantity: 1,
            unitPrice: 500000,
            subtotal: 500000,
          },
        ],
        tickets: [
          {
            id: 91,
            ticketCode: 'TCK-AABBCCDDEEFF',
            ticketTier: { name: 'VIP' },
          },
        ],
      }),
    };
    const mailer = { send: vi.fn().mockResolvedValue({ accepted: ['realuser@gmail.com'] }) };
    const service = new OrderMailService(
      orderRepo as unknown as Repository<Order>,
      mailer as unknown as Mailer,
      createConfig({
        MAIL_PROVIDER: 'webhook',
        GOOGLE_MAIL_WEBHOOK_URL: 'https://script.google.com/macros/s/test/exec',
        FRONTEND_URL: 'https://events.example.vn',
      }),
    );

    const res = await service.sendOrderConfirmationEmail(3);
    expect(res).toEqual({ sent: true });
    expect(mailer.send).toHaveBeenCalledWith(
      OrderConfirmationMail,
      expect.objectContaining({
        to: 'realuser@gmail.com',
        idempotencyKey: 'order-paid-ORD-20270101-CCCCCC',
        data: expect.objectContaining({
          orderCode: 'ORD-20270101-CCCCCC',
          discountAmount: 50000,
          supportHotline: '1900 9999',
          tickets: [
            expect.objectContaining({
              ticketCode: 'TCK-AABBCCDDEEFF',
              qrPngBuffer: expect.any(Buffer),
            }),
          ],
        }),
      }),
    );
  });

  it('catches mailer errors without throwing so webhook stays healthy', async () => {
    const orderRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 4,
        orderCode: 'ORD-20270101-DDDDDD',
        status: OrderStatus.PAID,
        eventId: 10,
        subtotalAmount: 100000,
        organizerDiscountAmount: 0,
        platformDiscountAmount: 0,
        totalAmount: 100000,
        voucherCode: null,
        paymentMethod: 'FREE_VOUCHER',
        user: { email: 'buyer@gmail.com', fullName: 'Buyer' },
        event: {
          title: 'Workshop',
          startTime: new Date('2027-02-01T02:00:00Z'),
          endTime: new Date('2027-02-01T05:00:00Z'),
          venueName: 'Hub',
          address: '1 Le Loi',
          city: 'Hà Nội',
          hotline: null,
          organizer: null,
        },
        items: [],
        tickets: [],
      }),
    };
    const mailer = { send: vi.fn().mockRejectedValue(new Error('timeout')) };
    const service = new OrderMailService(
      orderRepo as unknown as Repository<Order>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'file' }),
    );

    const res = await service.sendOrderConfirmationEmail(4);
    expect(res).toEqual({ sent: false, reason: 'timeout' });
  });
});
