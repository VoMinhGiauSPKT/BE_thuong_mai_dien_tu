import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { Mailer } from '@nestjs/mail';
import type { Repository } from 'typeorm';
import type { BannerBooking } from '../../banners/entities/banner-booking.entity.js';
import type { Event } from '../../events/entities/event.entity.js';
import type { EventPayout } from '../../payouts/entities/event-payout.entity.js';
import type { User } from '../../users/entities/user.entity.js';
import { NotificationMailService } from './notification-mail.service.js';
import { BannerDecisionMail } from '../templates/banner-decision.mail.js';
import { EventModerationMail } from '../templates/event-moderation.mail.js';
import { OrganizerDecisionMail } from '../templates/organizer-decision.mail.js';
import { PayoutCompletedMail } from '../templates/payout-completed.mail.js';

function createConfig(overrides: Record<string, string> = {}) {
  return {
    get: vi.fn((key: string, fallback = '') => overrides[key] ?? fallback),
  } as unknown as ConfigService;
}

describe('NotificationMailService', () => {
  it('sends organizer approval email with organizer portal link', async () => {
    const updatedAt = new Date('2027-01-01T10:00:00Z');
    const userRepo = {
      findOneBy: vi.fn().mockResolvedValue({
        id: 12,
        email: 'partner@gmail.com',
        fullName: 'Tran B',
        organizationName: 'Saigon Sound',
        organizerRejectionReason: null,
        updatedAt,
      }),
    };
    const mailer = { send: vi.fn().mockResolvedValue({ accepted: ['partner@gmail.com'] }) };
    const service = new NotificationMailService(
      userRepo as unknown as Repository<User>,
      {} as Repository<Event>,
      {} as Repository<EventPayout>,
      {} as Repository<BannerBooking>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'file', FRONTEND_URL: 'https://dgt.vn/' }),
    );

    const res = await service.sendOrganizerDecisionEmail(12, true);
    expect(res).toEqual({ sent: true });
    expect(mailer.send).toHaveBeenCalledWith(
      OrganizerDecisionMail,
      expect.objectContaining({
        to: 'partner@gmail.com',
        idempotencyKey: `organizer-12-approved-${updatedAt.getTime()}`,
        data: expect.objectContaining({
          recipientName: 'Tran B',
          organizationName: 'Saigon Sound',
          approved: true,
          rejectionReason: null,
          actionUrl: 'https://dgt.vn/organizer',
        }),
      }),
    );
  });

  it('sends organizer rejection email with reason and skips mock email on live provider', async () => {
    const userRepo = {
      findOneBy: vi.fn().mockResolvedValue({
        id: 13,
        email: 'mock@example.com',
        fullName: 'Mock',
        organizationName: 'Mock Org',
        organizerRejectionReason: 'Thiếu giấy phép',
        updatedAt: new Date('2027-01-01T10:00:00Z'),
      }),
    };
    const mailer = { send: vi.fn() };
    const service = new NotificationMailService(
      userRepo as unknown as Repository<User>,
      {} as Repository<Event>,
      {} as Repository<EventPayout>,
      {} as Repository<BannerBooking>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_test' }),
    );

    const res = await service.sendOrganizerDecisionEmail(13, false);
    expect(res).toEqual({ sent: false, skipped: true, reason: 'mock_email' });
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('sends event moderation rejected email with partner edit link', async () => {
    const updatedAt = new Date('2027-01-02T08:00:00Z');
    const eventRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 55,
        title: 'Indie Night 2027',
        slug: 'indie-night-2027',
        startTime: new Date('2027-03-01T12:00:00Z'),
        endTime: new Date('2027-03-01T15:00:00Z'),
        venueName: 'Sala',
        address: '10 Mai Chi Tho',
        city: 'TP. Hồ Chí Minh',
        rejectionReason: 'Ảnh banner mờ',
        updatedAt,
        organizer: {
          email: 'org@gmail.com',
          organizationName: 'Indie Hub',
          fullName: 'Le C',
        },
      }),
    };
    const mailer = { send: vi.fn().mockResolvedValue({ accepted: ['org@gmail.com'] }) };
    const service = new NotificationMailService(
      {} as Repository<User>,
      eventRepo as unknown as Repository<Event>,
      {} as Repository<EventPayout>,
      {} as Repository<BannerBooking>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'file', FRONTEND_URL: 'https://dgt.vn' }),
    );

    const res = await service.sendEventModerationEmail(55, false);
    expect(res).toEqual({ sent: true });
    expect(mailer.send).toHaveBeenCalledWith(
      EventModerationMail,
      expect.objectContaining({
        to: 'org@gmail.com',
        idempotencyKey: `event-55-rejected-${updatedAt.getTime()}`,
        data: expect.objectContaining({
          eventTitle: 'Indie Night 2027',
          approved: false,
          rejectionReason: 'Ảnh banner mờ',
          organizerEventUrl: 'https://dgt.vn/organizer/events/55',
          publicEventUrl: null,
        }),
      }),
    );
  });

  it('sends payout completed email and swallows mailer errors safely', async () => {
    const payoutRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 99,
        eventId: 55,
        amount: 9000000,
        grossRevenueSnapshot: 10000000,
        platformFeeSnapshot: 1000000,
        transferRef: 'FT2700112233',
        proofImageUrl: 'https://cdn.dgt.vn/proof.png',
        note: 'Đợt 1',
        paidAt: new Date('2027-01-05T09:00:00Z'),
        event: { title: 'Indie Night 2027' },
        organizer: {
          email: 'org@gmail.com',
          organizationName: 'Indie Hub',
          fullName: 'Le C',
        },
      }),
    };
    const mailer = { send: vi.fn().mockResolvedValue({ accepted: ['org@gmail.com'] }) };
    const service = new NotificationMailService(
      {} as Repository<User>,
      {} as Repository<Event>,
      payoutRepo as unknown as Repository<EventPayout>,
      {} as Repository<BannerBooking>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'file', FRONTEND_URL: 'https://dgt.vn' }),
    );

    const res = await service.sendPayoutCompletedEmail(99);
    expect(res).toEqual({ sent: true });
    expect(mailer.send).toHaveBeenCalledWith(
      PayoutCompletedMail,
      expect.objectContaining({
        to: 'org@gmail.com',
        idempotencyKey: 'payout-completed-99',
        data: expect.objectContaining({
          transferRef: 'FT2700112233',
          grossRevenue: 10000000,
          platformFee: 1000000,
          amount: 9000000,
          proofImageUrl: 'https://cdn.dgt.vn/proof.png',
        }),
      }),
    );

    mailer.send.mockRejectedValueOnce(new Error('smtp down'));
    const failed = await service.sendPayoutCompletedEmail(99);
    expect(failed).toEqual({ sent: false, reason: 'smtp down' });
  });

  it('sends banner decision email when admin approves or rejects', async () => {
    const updatedAt = new Date('2027-01-06T10:00:00Z');
    const bannerRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 7,
        eventId: 55,
        bookingCode: 'BNR-20270106-ABCDEF',
        slotNumber: 1,
        amount: 500000,
        startAt: new Date('2027-01-07T00:00:00Z'),
        endAt: new Date('2027-01-14T00:00:00Z'),
        paymentExpiresAt: new Date('2027-01-07T10:00:00Z'),
        rejectionReason: null,
        updatedAt,
        event: { title: 'Indie Night 2027' },
        organizer: {
          email: 'org@gmail.com',
          organizationName: 'Indie Hub',
          fullName: 'Le C',
        },
      }),
    };
    const mailer = {
      send: vi.fn().mockResolvedValue({ accepted: ['org@gmail.com'] }),
    };
    const service = new NotificationMailService(
      {} as Repository<User>,
      {} as Repository<Event>,
      {} as Repository<EventPayout>,
      bannerRepo as unknown as Repository<BannerBooking>,
      mailer as unknown as Mailer,
      createConfig({ MAIL_PROVIDER: 'file', FRONTEND_URL: 'https://dgt.vn' }),
    );

    const res = await service.sendBannerDecisionEmail(7, true);
    expect(res).toEqual({ sent: true });
    expect(mailer.send).toHaveBeenCalledWith(
      BannerDecisionMail,
      expect.objectContaining({
        to: 'org@gmail.com',
        idempotencyKey: `banner-7-approved-${updatedAt.getTime()}`,
        data: expect.objectContaining({
          bookingCode: 'BNR-20270106-ABCDEF',
          slotNumber: 1,
          amount: 500000,
          approved: true,
          actionUrl: 'https://dgt.vn/organizer/banners/7',
        }),
      }),
    );
  });
});
