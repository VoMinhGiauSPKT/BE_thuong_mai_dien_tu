import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import {
  AdminComplaintsController,
  MyComplaintsController,
  OrganizerComplaintsController,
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
    ]),
    UploadsModule,
  ],
  controllers: [
    MyComplaintsController,
    OrganizerComplaintsController,
    AdminComplaintsController,
  ],
  providers: [ComplaintsService],
})
export class ComplaintsModule {}
