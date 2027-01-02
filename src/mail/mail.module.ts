import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  FileMailTransport,
  MailModule as NestMailModule,
  ResendTransport,
  SmtpTransport,
} from '@nestjs/mail';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BannerBooking } from '../banners/entities/banner-booking.entity.js';
import { Event } from '../events/entities/event.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { EventPayout } from '../payouts/entities/event-payout.entity.js';
import { User } from '../users/entities/user.entity.js';
import {
  DEFAULT_MAIL_FROM,
  DEFAULT_MAIL_OUTPUT_DIR,
} from './mail.constants.js';
import { resolveMailProvider } from './utils/mail.util.js';
import { NotificationMailService } from './services/notification-mail.service.js';
import { OrderMailService } from './services/order-mail.service.js';
import { BannerDecisionMail } from './templates/banner-decision.mail.js';
import { EventModerationMail } from './templates/event-moderation.mail.js';
import { OrderConfirmationMail } from './templates/order-confirmation.mail.js';
import { OrganizerDecisionMail } from './templates/organizer-decision.mail.js';
import { PayoutCompletedMail } from './templates/payout-completed.mail.js';
import { AppsScriptWebhookTransport } from './transports/apps-script-webhook.transport.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, User, Event, EventPayout, BannerBooking]),
    NestMailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const provider = resolveMailProvider(config);
        const from =
          config.get<string>('MAIL_FROM', '').trim() || DEFAULT_MAIL_FROM;

        if (provider === 'resend') {
          const apiKey = config.get<string>('RESEND_API_KEY', '').trim();
          return {
            from,
            transport: new ResendTransport({ apiKey }),
          };
        }

        if (provider === 'webhook') {
          const url = config.get<string>('GOOGLE_MAIL_WEBHOOK_URL', '').trim();
          const secret = config
            .get<string>('GOOGLE_MAIL_WEBHOOK_SECRET', '')
            .trim();
          return {
            from,
            transport: new AppsScriptWebhookTransport({ url, secret }),
          };
        }

        if (provider === 'smtp') {
          const url = config.get<string>('SMTP_URL', '').trim();
          return {
            from,
            transport: new SmtpTransport({ url, pool: true }),
          };
        }

        const dir =
          config.get<string>('MAIL_OUTPUT_DIR', '').trim() ||
          DEFAULT_MAIL_OUTPUT_DIR;
        return {
          from,
          transport: new FileMailTransport({
            directory: resolve(process.cwd(), dir),
          }),
        };
      },
    }),
  ],
  providers: [
    OrderConfirmationMail,
    OrganizerDecisionMail,
    EventModerationMail,
    PayoutCompletedMail,
    BannerDecisionMail,
    OrderMailService,
    NotificationMailService,
  ],
  exports: [OrderMailService, NotificationMailService],
})
export class MailModule {}
