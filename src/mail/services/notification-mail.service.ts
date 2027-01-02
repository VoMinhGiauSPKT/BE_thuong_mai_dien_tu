import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Mailer } from '@nestjs/mail';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BannerBooking } from '../../banners/entities/banner-booking.entity.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventPayout } from '../../payouts/entities/event-payout.entity.js';
import { User } from '../../users/entities/user.entity.js';
import {
  formatVnDateTime,
  getFrontendBaseUrl,
  isMockEmailAddress,
  resolveMailProvider,
} from '../utils/mail.util.js';
import { BannerDecisionMail } from '../templates/banner-decision.mail.js';
import { EventModerationMail } from '../templates/event-moderation.mail.js';
import { OrganizerDecisionMail } from '../templates/organizer-decision.mail.js';
import { PayoutCompletedMail } from '../templates/payout-completed.mail.js';

export type MailSendResult = {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
};

@Injectable()
export class NotificationMailService {
  private readonly logger = new Logger(NotificationMailService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(EventPayout)
    private readonly payoutRepo: Repository<EventPayout>,
    @InjectRepository(BannerBooking)
    private readonly bannerBookingRepo: Repository<BannerBooking>,
    private readonly mailer: Mailer,
    private readonly configService: ConfigService,
  ) {}

  private shouldSkipRecipient(
    email: string | null | undefined,
    context: string,
  ): { skip: boolean; reason?: string; provider: string } {
    const provider = resolveMailProvider(this.configService);
    const trimmed = email?.trim() ?? '';
    if (!trimmed) {
      return { skip: true, reason: 'missing_email', provider };
    }
    if (provider !== 'file' && isMockEmailAddress(trimmed)) {
      this.logger.log(
        `Skipped real email for mock address ${trimmed} (${context})`,
      );
      return { skip: true, reason: 'mock_email', provider };
    }
    return { skip: false, provider };
  }

  async sendOrganizerDecisionEmail(
    userId: number,
    approved: boolean,
    rejectionReason?: string | null,
  ): Promise<MailSendResult> {
    try {
      const user = await this.userRepo.findOneBy({ id: userId });
      if (!user) {
        return { sent: false, skipped: true, reason: 'user_not_found' };
      }

      const check = this.shouldSkipRecipient(
        user.email,
        `organizer-decision userId=${userId}`,
      );
      if (check.skip) {
        return { sent: false, skipped: true, reason: check.reason };
      }

      const frontendUrl = getFrontendBaseUrl(this.configService);
      const stamp = user.updatedAt?.getTime() ?? Date.now();
      const decision = approved ? 'approved' : 'rejected';

      await this.mailer.send(OrganizerDecisionMail, {
        to: user.email.trim(),
        idempotencyKey: `organizer-${user.id}-${decision}-${stamp}`,
        data: {
          recipientName: user.fullName || 'Quý đối tác',
          organizationName: user.organizationName || 'Đơn vị của bạn',
          approved,
          rejectionReason: approved
            ? null
            : (rejectionReason ?? user.organizerRejectionReason ?? null),
          actionUrl: approved
            ? `${frontendUrl}/organizer`
            : `${frontendUrl}/profile/partner`,
        },
      });

      this.logger.log(
        `Organizer ${decision} email sent to userId=${userId} via ${check.provider}`,
      );
      return { sent: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to send organizer decision email for userId=${userId}: ${reason}`,
      );
      return { sent: false, reason };
    }
  }

  async sendEventModerationEmail(
    eventId: number,
    approved: boolean,
    rejectionReason?: string | null,
  ): Promise<MailSendResult> {
    try {
      const event = await this.eventRepo.findOne({
        where: { id: eventId },
        relations: { organizer: true },
      });
      if (!event) {
        return { sent: false, skipped: true, reason: 'event_not_found' };
      }

      const check = this.shouldSkipRecipient(
        event.organizer?.email,
        `event-moderation eventId=${eventId}`,
      );
      if (check.skip) {
        return { sent: false, skipped: true, reason: check.reason };
      }

      const frontendUrl = getFrontendBaseUrl(this.configService);
      const stamp = event.updatedAt?.getTime() ?? Date.now();
      const decision = approved ? 'approved' : 'rejected';

      await this.mailer.send(EventModerationMail, {
        to: event.organizer.email.trim(),
        idempotencyKey: `event-${event.id}-${decision}-${stamp}`,
        data: {
          organizerName:
            event.organizer.organizationName ||
            event.organizer.fullName ||
            'Quý đối tác',
          eventTitle: event.title,
          approved,
          rejectionReason: approved
            ? null
            : (rejectionReason ?? event.rejectionReason ?? null),
          startTimeText: formatVnDateTime(new Date(event.startTime)),
          endTimeText: formatVnDateTime(new Date(event.endTime)),
          venueName: event.venueName,
          address: event.address,
          city: event.city,
          organizerEventUrl: `${frontendUrl}/organizer/events/${event.id}`,
          publicEventUrl:
            approved && event.slug
              ? `${frontendUrl}/events/${event.slug}`
              : null,
        },
      });

      this.logger.log(
        `Event ${decision} email sent for eventId=${eventId} via ${check.provider}`,
      );
      return { sent: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to send event moderation email for eventId=${eventId}: ${reason}`,
      );
      return { sent: false, reason };
    }
  }

  async sendPayoutCompletedEmail(payoutId: number): Promise<MailSendResult> {
    try {
      const payout = await this.payoutRepo.findOne({
        where: { id: payoutId },
        relations: { event: true, organizer: true },
      });
      if (!payout) {
        return { sent: false, skipped: true, reason: 'payout_not_found' };
      }

      const check = this.shouldSkipRecipient(
        payout.organizer?.email,
        `payout-completed payoutId=${payoutId}`,
      );
      if (check.skip) {
        return { sent: false, skipped: true, reason: check.reason };
      }

      const frontendUrl = getFrontendBaseUrl(this.configService);

      await this.mailer.send(PayoutCompletedMail, {
        to: payout.organizer.email.trim(),
        idempotencyKey: `payout-completed-${payout.id}`,
        data: {
          organizerName:
            payout.organizer.organizationName ||
            payout.organizer.fullName ||
            'Quý đối tác',
          eventTitle: payout.event?.title ?? `Sự kiện #${payout.eventId}`,
          transferRef: payout.transferRef,
          paidAtText: formatVnDateTime(new Date(payout.paidAt)),
          grossRevenue: Number(payout.grossRevenueSnapshot ?? 0),
          platformFee: Number(payout.platformFeeSnapshot ?? 0),
          amount: Number(payout.amount),
          note: payout.note ?? null,
          proofImageUrl: payout.proofImageUrl ?? null,
          organizerEventUrl: `${frontendUrl}/organizer/events/${payout.eventId}`,
        },
      });

      this.logger.log(
        `Payout completed email sent for payoutId=${payoutId} via ${check.provider}`,
      );
      return { sent: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to send payout completed email for payoutId=${payoutId}: ${reason}`,
      );
      return { sent: false, reason };
    }
  }

  async sendBannerDecisionEmail(
    bookingId: number,
    approved: boolean,
    rejectionReason?: string | null,
  ): Promise<MailSendResult> {
    try {
      const booking = await this.bannerBookingRepo.findOne({
        where: { id: bookingId },
        relations: { event: true, organizer: true },
      });
      if (!booking) {
        return { sent: false, skipped: true, reason: 'booking_not_found' };
      }

      const check = this.shouldSkipRecipient(
        booking.organizer?.email,
        `banner-decision bookingId=${bookingId}`,
      );
      if (check.skip) {
        return { sent: false, skipped: true, reason: check.reason };
      }

      const frontendUrl = getFrontendBaseUrl(this.configService);
      const decision = approved ? 'approved' : 'rejected';
      const stamp = booking.updatedAt?.getTime() ?? Date.now();

      await this.mailer.send(BannerDecisionMail, {
        to: booking.organizer.email.trim(),
        idempotencyKey: `banner-${booking.id}-${decision}-${stamp}`,
        data: {
          organizerName:
            booking.organizer.organizationName ||
            booking.organizer.fullName ||
            'Quý đối tác',
          eventTitle: booking.event?.title ?? `Sự kiện #${booking.eventId}`,
          bookingCode: booking.bookingCode,
          slotNumber: booking.slotNumber,
          startAtText: formatVnDateTime(new Date(booking.startAt)),
          endAtText: formatVnDateTime(new Date(booking.endAt)),
          amount: Number(booking.amount),
          paymentDeadlineText:
            approved && booking.paymentExpiresAt
              ? formatVnDateTime(new Date(booking.paymentExpiresAt))
              : null,
          approved,
          rejectionReason: approved
            ? null
            : (rejectionReason ?? booking.rejectionReason ?? null),
          actionUrl: approved
            ? `${frontendUrl}/organizer/banners/${booking.id}`
            : `${frontendUrl}/organizer/banners`,
        },
      });

      this.logger.log(
        `Banner ${decision} email sent for bookingId=${bookingId} via ${check.provider}`,
      );
      return { sent: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to send banner decision email for bookingId=${bookingId}: ${reason}`,
      );
      return { sent: false, reason };
    }
  }
}
