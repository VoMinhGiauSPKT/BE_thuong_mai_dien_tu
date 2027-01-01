import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventComplaint } from '../complaints/entities/event-complaint.entity.js';
import { Event } from '../events/entities/event.entity.js';
import { MailModule } from '../mail/mail.module.js';
import { Order } from '../orders/entities/order.entity.js';
import { EventPayout } from './entities/event-payout.entity.js';
import {
  AdminPayoutsController,
  OrganizerPayoutsController,
} from './payouts.controller.js';
import { PayoutsService } from './payouts.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([EventPayout, Event, Order, EventComplaint]),
    MailModule,
  ],
  controllers: [AdminPayoutsController, OrganizerPayoutsController],
  providers: [PayoutsService],
})
export class PayoutsModule {}
