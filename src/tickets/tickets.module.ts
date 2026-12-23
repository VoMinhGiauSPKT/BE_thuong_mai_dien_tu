import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { TicketTier } from './entities/ticket-tier.entity.js';
import { Ticket } from './entities/ticket.entity.js';
import {
  AdminEventTicketsController,
  MyTicketsController,
  OrganizerTicketsController,
  PublicEventTicketsController,
} from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([TicketTier, Ticket, Event])],
  controllers: [
    PublicEventTicketsController,
    OrganizerTicketsController,
    AdminEventTicketsController,
    MyTicketsController,
  ],
  providers: [TicketsService],
})
export class TicketsModule {}
