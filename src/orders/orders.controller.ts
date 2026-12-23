import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import type { JwtPayload } from '../common/interfaces/jwt-payload.interface.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { GetAdminOrdersQueryDto } from './dto/get-admin-orders-query.dto.js';
import { GetOrdersQueryDto } from './dto/get-orders-query.dto.js';
import { SepayWebhookDto } from './dto/sepay-webhook.dto.js';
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

  @Get(':orderCode/payment-info')
  getPaymentInfo(
    @Param('orderCode') orderCode: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.ordersService.getPaymentInfo(orderCode, currentUser.sub);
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

@Controller('payments')
export class PaymentsController {
  constructor(private readonly ordersService: OrdersService) {}

  @Public()
  @HttpCode(200)
  @Post('sepay-webhook')
  handleSepayWebhook(
    @Headers('authorization') authHeader: string | undefined,
    @Body() dto: SepayWebhookDto,
  ) {
    return this.ordersService.handleSepayWebhook(authHeader, dto);
  }
}
