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
import { OrderPaymentService } from './services/order-payment.service.js';
import { OrderQueryService } from './services/order-query.service.js';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderPaymentService: OrderPaymentService,
    private readonly orderQueryService: OrderQueryService,
  ) {}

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
    return this.orderQueryService.getMyOrders(currentUser.sub, query);
  }

  @Get(':orderCode/payment-info')
  getPaymentInfo(
    @Param('orderCode') orderCode: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.orderPaymentService.getPaymentInfo(orderCode, currentUser.sub);
  }

  @Post(':orderCode/pay-mock')
  payMockOrder(
    @Param('orderCode') orderCode: string,
    @CurrentUser() currentUser: JwtPayload,
  ) {
    return this.orderPaymentService.payMockOrder(orderCode, currentUser.sub);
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
    return this.orderQueryService.getOrderByCode(
      orderCode,
      currentUser.sub,
      currentUser.role,
    );
  }
}

@Controller('organizer/events')
export class OrganizerOrdersController {
  constructor(private readonly orderQueryService: OrderQueryService) {}

  @Roles(UserRole.ORGANIZER)
  @Get(':eventId/orders')
  getOrganizerEventOrders(
    @Param('eventId', ParseIntPipe) eventId: number,
    @CurrentUser() currentUser: JwtPayload,
    @Query() query: GetOrdersQueryDto,
  ) {
    return this.orderQueryService.getOrganizerEventOrders(
      eventId,
      currentUser.sub,
      query,
    );
  }
}

@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly orderQueryService: OrderQueryService) {}

  @Roles(UserRole.ADMIN)
  @Get()
  getAdminOrders(@Query() query: GetAdminOrdersQueryDto) {
    return this.orderQueryService.getAdminOrders(query);
  }
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly orderPaymentService: OrderPaymentService) {}

  @Public()
  @HttpCode(200)
  @Post('sepay-webhook')
  handleSepayWebhook(
    @Headers('authorization') authHeader: string | undefined,
    @Body() dto: SepayWebhookDto,
  ) {
    return this.orderPaymentService.handleSepayWebhook(authHeader, dto);
  }
}
