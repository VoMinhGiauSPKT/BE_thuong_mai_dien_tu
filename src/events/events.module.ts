import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from '../categories/categories.module.js';
import { Event } from './entities/event.entity.js';
import {
  AdminEventsController,
  EventsController,
  OrganizerEventsController,
} from './events.controller.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Event]), CategoriesModule],
  controllers: [
    EventsController,
    OrganizerEventsController,
    AdminEventsController,
  ],
  providers: [EventsService],
  exports: [TypeOrmModule, EventsService],
})
export class EventsModule {}
