import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { EventPayout } from '../payouts/entities/event-payout.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import {
  AdminComplaintsController,
  MyComplaintsController,
} from './complaints.controller.js';
import { ComplaintsService } from './complaints.service.js';
import { ComplaintTicketTier } from './entities/complaint-ticket-tier.entity.js';
import { EventComplaint } from './entities/event-complaint.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EventComplaint,
      ComplaintTicketTier,
      Ticket,
      Event,
      EventPayout,
    ]),
    UploadsModule,
  ],
  controllers: [MyComplaintsController, AdminComplaintsController],
  providers: [ComplaintsService],
})
export class ComplaintsModule {}
