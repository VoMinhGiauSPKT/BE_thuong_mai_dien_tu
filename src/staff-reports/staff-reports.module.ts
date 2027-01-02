import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { User } from '../users/entities/user.entity.js';
import { StaffReportOrder } from './entities/staff-report-order.entity.js';
import { StaffReport } from './entities/staff-report.entity.js';
import {
  OrganizerStaffReportsController,
  StaffReportsController,
} from './staff-reports.controller.js';
import { OrganizerStaffReportsService } from './services/organizer-staff-reports.service.js';
import { StaffReportsSupportService } from './services/staff-reports-support.service.js';
import { StaffReportsService } from './services/staff-reports.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StaffReport,
      StaffReportOrder,
      Event,
      Order,
      TicketTier,
      User,
    ]),
    UploadsModule,
  ],
  controllers: [
    StaffReportsController,
    OrganizerStaffReportsController,
  ],
  providers: [
    StaffReportsSupportService,
    StaffReportsService,
    OrganizerStaffReportsService,
  ],
})
export class StaffReportsModule {}
