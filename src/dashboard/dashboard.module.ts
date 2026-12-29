import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { Event } from '../events/entities/event.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import {
  AdminDashboardController,
  OrganizerDashboardController,
} from './dashboard.controller.js';
import { SecurityLogsModule } from './security-logs.module.js';
import { AdminDashboardService } from './services/admin-dashboard.service.js';
import { OrganizerDashboardService } from './services/organizer-dashboard.service.js';
import { SystemMetricsService } from './system-metrics.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Event, Order, Ticket, TicketTier, Category]),
    SecurityLogsModule,
  ],
  controllers: [AdminDashboardController, OrganizerDashboardController],
  providers: [
    AdminDashboardService,
    OrganizerDashboardService,
    SystemMetricsService,
  ],
  exports: [SystemMetricsService],
})
export class DashboardModule {}
