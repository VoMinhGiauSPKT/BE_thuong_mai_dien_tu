import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityLogsModule } from '../dashboard/security-logs.module.js';
import { Event } from '../events/entities/event.entity.js';
import { VouchersModule } from '../vouchers/vouchers.module.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';
import {
  AdminOrdersController,
  OrdersController,
  OrganizerOrdersController,
  PaymentsController,
} from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, OrderItem, Event]),
    SecurityLogsModule,
    VouchersModule,
  ],
  controllers: [
    OrdersController,
    OrganizerOrdersController,
    AdminOrdersController,
    PaymentsController,
  ],
  providers: [OrdersService],
})
export class OrdersModule {}
