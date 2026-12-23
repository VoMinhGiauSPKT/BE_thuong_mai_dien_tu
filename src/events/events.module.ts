import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from '../categories/categories.module.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Event } from './entities/event.entity.js';
import {
  AdminEventsController,
  EventsController,
  OrganizerEventsController,
} from './events.controller.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Event, TicketTier]), CategoriesModule],
  controllers: [
    EventsController,
    OrganizerEventsController,
    AdminEventsController,
  ],
  providers: [EventsService],
  exports: [TypeOrmModule],
})
export class EventsModule {}
