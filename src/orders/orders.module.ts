import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { BannersModule } from '../banners/banners.module.js';
import { MailModule } from '../mail/mail.module.js';
import { SecurityLogsModule } from '../security-logs/security-logs.module.js';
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
import { OrderFulfillmentService } from './services/order-fulfillment.service.js';
import { OrderPaymentService } from './services/order-payment.service.js';
import { OrderQueryService } from './services/order-query.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, OrderItem, Event]),
    AnalyticsModule,
    BannersModule,
    MailModule,
    SecurityLogsModule,
    VouchersModule,
  ],
  controllers: [
    OrdersController,
    OrganizerOrdersController,
    AdminOrdersController,
    PaymentsController,
  ],
  providers: [
    OrderFulfillmentService,
    OrderPaymentService,
    OrderQueryService,
    OrdersService,
  ],
})
export class OrdersModule {}
