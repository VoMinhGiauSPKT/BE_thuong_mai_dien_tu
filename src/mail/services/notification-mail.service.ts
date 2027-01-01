import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Mailer } from '@nestjs/mail';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Event } from '../../events/entities/event.entity.js';
import { EventPayout } from '../../payouts/entities/event-payout.entity.js';
import { User } from '../../users/entities/user.entity.js';
import {
  formatVnDateTime,
  getFrontendBaseUrl,
  isMockEmailAddress,
  resolveMailProvider,
} from '../utils/mail.util.js';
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
}
