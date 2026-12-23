import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import {
  AdminDashboardController,
  OrganizerDashboardController,
} from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { SystemMetricsService } from './system-metrics.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Event, Order, Ticket, TicketTier])],
  controllers: [AdminDashboardController, OrganizerDashboardController],
  providers: [DashboardService, SystemMetricsService],
  exports: [SystemMetricsService],
})
export class DashboardModule {}
