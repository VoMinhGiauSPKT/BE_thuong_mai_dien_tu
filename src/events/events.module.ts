import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from '../categories/categories.module.js';
import { MailModule } from '../mail/mail.module.js';
import { Event } from './entities/event.entity.js';
import {
  AdminEventsController,
  EventsController,
  OrganizerEventsController,
} from './events.controller.js';
import { AdminEventsService } from './services/admin-events.service.js';
import { OrganizerEventsService } from './services/organizer-events.service.js';
import { PublicEventsService } from './services/public-events.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Event]), CategoriesModule, MailModule],
  controllers: [
    EventsController,
    OrganizerEventsController,
    AdminEventsController,
  ],
  providers: [PublicEventsService, OrganizerEventsService, AdminEventsService],
  exports: [TypeOrmModule],
})
export class EventsModule {}
