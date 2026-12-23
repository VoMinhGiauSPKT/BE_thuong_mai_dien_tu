import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { GetAdminOrdersQueryDto } from './dto/get-admin-orders-query.dto.js';
import { GetOrdersQueryDto } from './dto/get-orders-query.dto.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  createOrder(
    @CurrentUser() currentUser: JwtPayload,
    @Body() dto: CreateOrderDto,
  ) {
    return this.ordersService.createOrder(currentUser.sub, dto);
  }

  @Get('my-orders')
  getMyOrders(
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetOrdersQueryDto,
  ) {
    return this.ordersService.getMyOrders(currentUser.sub, query);
  }

  @Post(':orderCode/pay-mock')
  payMockOrder(
    @Param('orderCode') orderCode: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.ordersService.payMockOrder(orderCode, currentUser.sub);
  }

  @Post(':orderCode/cancel')
  cancelOrder(
    @Param('orderCode') orderCode: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.ordersService.cancelOrder(orderCode, currentUser.sub);
  }

  @Get(':orderCode')
  getOrderByCode(
    @Param('orderCode') orderCode: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.ordersService.getOrderByCode(
      orderCode,
      currentUser.sub,
      currentUser.role,
    );
  }
}

@Controller('organizer/events')
export class OrganizerOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Roles(UserRole.ORGANIZER)
  @Get(':eventId/orders')
  getOrganizerEventOrders(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetOrdersQueryDto,
  ) {
    return this.ordersService.getOrganizerEventOrders(
      eventId,
      currentUser.sub,
      query,
    );
  }
}

@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Roles(UserRole.ADMIN)
  @Get()
  getAdminOrders(@Query() query: GetAdminOrdersQueryDto) {
    return this.ordersService.getAdminOrders(query);
  }
}
