import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { SecurityLogsModule } from '../dashboard/security-logs.module.js';
import { Event } from '../events/entities/event.entity.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { VoucherUsage } from './entities/voucher-usage.entity.js';
import { Voucher } from './entities/voucher.entity.js';
import { VouchersController } from './vouchers.controller.js';
import { VouchersService } from './vouchers.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Voucher,
      VoucherUsage,
      Event,
      Category,
      TicketTier,
    ]),
    SecurityLogsModule,
  ],
  controllers: [VouchersController],
  providers: [VouchersService],
  exports: [VouchersService, TypeOrmModule],
})
export class VouchersModule {}
