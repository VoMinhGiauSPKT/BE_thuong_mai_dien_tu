import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityLogsModule } from '../security-logs/security-logs.module.js';
import { Event } from '../events/entities/event.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { User } from '../users/entities/user.entity.js';
import { CheckInController } from './check-in.controller.js';
import { CheckInService } from './check-in.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Event, Ticket, TicketTier, User]),
    SecurityLogsModule,
  ],
  controllers: [CheckInController],
  providers: [CheckInService],
})
export class CheckInModule {}
