import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import {
  AdminEventTrackingController,
  AnalyticsController,
} from './analytics.controller.js';
import { AnalyticsService } from './services/analytics.service.js';
import { TrackingEvent } from './entities/tracking-event.entity.js';
import { TrafficVisit } from './entities/traffic-visit.entity.js';
import { EventTrackingReportService } from './services/event-tracking-report.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TrafficVisit,
      TrackingEvent,
      Event,
      Order,
      Ticket,
      TicketTier,
    ]),
  ],
  controllers: [AnalyticsController, AdminEventTrackingController],
  providers: [AnalyticsService, EventTrackingReportService],
  exports: [AnalyticsService, EventTrackingReportService, TypeOrmModule],
})
export class AnalyticsModule {}
