import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { SecurityLogsModule } from '../dashboard/security-logs.module.js';
import { Event } from '../events/entities/event.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { VoucherCode } from './entities/voucher-code.entity.js';
import { Voucher } from './entities/voucher.entity.js';
import { AdminVouchersService } from './services/admin-vouchers.service.js';
import { OrganizerVouchersService } from './services/organizer-vouchers.service.js';
import { VoucherRedemptionService } from './services/voucher-redemption.service.js';
import { VoucherSupportService } from './services/voucher-support.service.js';
import {
  AdminVouchersController,
  OrganizerVouchersController,
  VouchersController,
} from './vouchers.controller.js';
import { VouchersService } from './vouchers.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Voucher, VoucherCode, Event, Category, TicketTier]),
    SecurityLogsModule,
  ],
  controllers: [
    VouchersController,
    OrganizerVouchersController,
    AdminVouchersController,
  ],
  providers: [
    VoucherSupportService,
    OrganizerVouchersService,
    AdminVouchersService,
    VoucherRedemptionService,
    VouchersService,
  ],
  exports: [VouchersService, VoucherRedemptionService, TypeOrmModule],
})
export class VouchersModule {}
