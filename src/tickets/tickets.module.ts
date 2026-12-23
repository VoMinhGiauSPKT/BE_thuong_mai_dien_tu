import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { TicketTier } from './entities/ticket-tier.entity.js';
import {
  AdminEventTicketsController,
  OrganizerTicketsController,
  PublicEventTicketsController,
} from './tickets.controller.js';
import { TicketsService } from './tickets.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([TicketTier, Event])],
  controllers: [
    PublicEventTicketsController,
    OrganizerTicketsController,
    AdminEventTicketsController,
  ],
  providers: [TicketsService],
})
export class TicketsModule {}
