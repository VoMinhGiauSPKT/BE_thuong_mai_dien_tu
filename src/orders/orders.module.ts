import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Event } from '../events/entities/event.entity.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';
import {
  AdminOrdersController,
  OrdersController,
  OrganizerOrdersController,
} from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Order, OrderItem, Event])],
  controllers: [
    OrdersController,
    OrganizerOrdersController,
    AdminOrdersController,
  ],
  providers: [OrdersService],
})
export class OrdersModule {}
