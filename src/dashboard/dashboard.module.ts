import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { BannerBooking } from '../banners/entities/banner-booking.entity.js';
import { Category } from '../categories/entities/category.entity.js';
import { Event } from '../events/entities/event.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { ObservabilityModule } from '../observability/observability.module.js';
import { SecurityLogsModule } from '../security-logs/security-logs.module.js';
import {
  AdminDashboardController,
  OrganizerDashboardController,
} from './dashboard.controller.js';
import { AdminDashboardService } from './services/admin-dashboard.service.js';
import { OrganizerDashboardService } from './services/organizer-dashboard.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Event,
      Order,
      Ticket,
      TicketTier,
      Category,
      BannerBooking,
    ]),
    AnalyticsModule,
    SecurityLogsModule,
    ObservabilityModule,
  ],
  controllers: [AdminDashboardController, OrganizerDashboardController],
  providers: [AdminDashboardService, OrganizerDashboardService],
})
export class DashboardModule {}
