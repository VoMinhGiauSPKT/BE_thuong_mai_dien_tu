import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AnalyticsService } from '../analytics/services/analytics.service.js';
import { resolveTrafficSource } from '../analytics/enums/traffic-source.enum.js';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { Event } from '../events/entities/event.entity.js';
import { OrderMailService } from '../mail/services/order-mail.service.js';
import {
  OrderHoldService,
  type HoldReservationItem,
} from '../redis/order-hold.service.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { VouchersService } from '../vouchers/vouchers.service.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';
import { OrderStatus } from './enums/order-status.enum.js';
import {
  EXPIRE_PENDING_BATCH_SIZE,
  FREE_VOUCHER_PAYMENT_METHOD,
  VIETQR_PAYMENT_METHOD,
} from './orders.constants.js';
import { OrderFulfillmentService } from './services/order-fulfillment.service.js';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly orderHoldService: OrderHoldService,
    private readonly vouchersService: VouchersService,
    private readonly fulfillment: OrderFulfillmentService,
    private readonly analyticsService: AnalyticsService,
    private readonly orderMailService: OrderMailService,
  ) {}

  async createOrder(userId: number, dto: CreateOrderDto) {
    const seenTierIds = new Set<number>();
    for (const item of dto.items) {
      if (seenTierIds.has(item.ticketTierId)) {
        throw new BadRequestException(
          'Danh sách vùng vé có mục bị trùng, vui lòng gộp số lượng',
        );
      }
      seenTierIds.add(item.ticketTierId);
    }

    const sortedItems = [...dto.items].sort(
      (a, b) => a.ticketTierId - b.ticketTierId,
    );

    const event = await this.eventRepo.findOne({
      where: { id: dto.eventId },
      select: {
        id: true,
        status: true,
        title: true,
        startTime: true,
        endTime: true,
      },
    });
    this.fulfillment.assertEventOpenForSale(event, true);

    const tierIds = sortedItems.map((item) => item.ticketTierId);
    const tiers = await this.orderRepo.manager.find(TicketTier, {
      where: { id: In(tierIds) },
    });
    const tierMap = new Map(tiers.map((tier) => [tier.id, tier]));
    this.fulfillment.assertTiersAvailable(tierMap, sortedItems, event.id);

    let totalAmount = 0;
    const holdItems: HoldReservationItem[] = [];
    const orderItemsToCreate: Array<{
      ticketTierId: number;
      tierName: string;
      unitPrice: number;
      quantity: number;
      subtotal: number;
    }> = [];

    for (const item of sortedItems) {
      const tier = tierMap.get(item.ticketTierId)!;
      const dbAvailable = Math.max(0, tier.totalQuantity - tier.soldQuantity);

      holdItems.push({
        ticketTierId: tier.id,
        tierName: tier.name,
        dbAvailable,
        quantity: item.quantity,
      });

      const unitPrice = Number(tier.price);
      const subtotal = Number((unitPrice * item.quantity).toFixed(2));
      totalAmount = Number((totalAmount + subtotal).toFixed(2));

      orderItemsToCreate.push({
        ticketTierId: tier.id,
        tierName: tier.name,
        unitPrice,
        quantity: item.quantity,
        subtotal,
      });
    }

    const orderCode = this.fulfillment.generateOrderCode();
    const expiresAt = new Date(
      Date.now() + this.fulfillment.getHoldDurationMs(),
    );

    await this.orderHoldService.reserveHolds(
      orderCode,
      holdItems,
      expiresAt.getTime(),
    );

    let savedOrder: Order;
    try {
      savedOrder = await this.orderRepo.manager.transaction(async (manager) => {
        const freshEvent = await manager.findOne(Event, {
          where: { id: dto.eventId },
          select: {
            id: true,
            status: true,
            organizerId: true,
            categoryId: true,
            startTime: true,
            endTime: true,
          },
        });
        this.fulfillment.assertEventOpenForSale(freshEvent);

        const freshTiers = await manager.find(TicketTier, {
          where: { id: In(tierIds) },
        });
        const freshTierMap = new Map(freshTiers.map((t) => [t.id, t]));
        this.fulfillment.assertTiersAvailable(freshTierMap, sortedItems);

        const subtotalAmount = Math.round(totalAmount);
        let organizerDiscountAmount = 0;
        let platformDiscountAmount = 0;
        let finalTotalAmount = subtotalAmount;
        let appliedVoucherCode: string | null = null;
        let reservedVoucher:
          | Awaited<ReturnType<VouchersService['reserveVoucherForOrder']>>
          | null = null;

        if (dto.voucherCode && dto.voucherId) {
          throw new BadRequestException(
            'Mỗi đơn hàng chỉ áp dụng tối đa 1 mã giảm giá',
          );
        }

        if (dto.voucherCode || dto.voucherId) {
          reservedVoucher = await this.vouchersService.reserveVoucherForOrder(
            manager,
            {
              userId,
              event: freshEvent,
              subtotalAmount,
              voucherCode: dto.voucherCode,
              voucherId: dto.voucherId,
            },
          );
          organizerDiscountAmount =
            reservedVoucher.pricing.organizerDiscountAmount;
          platformDiscountAmount =
            reservedVoucher.pricing.platformDiscountAmount;
          finalTotalAmount = reservedVoucher.pricing.totalAmount;
          appliedVoucherCode = reservedVoucher.voucherCodeEntity.code;
        }

        const isFreeOrder = finalTotalAmount === 0;
        const billableAmount = subtotalAmount - organizerDiscountAmount;
        const { platformFee, organizerNetAmount } =
          this.fulfillment.calculateFeeBreakdown(billableAmount);

        const trafficSource = resolveTrafficSource(dto.utmSource, dto.referrer);

        let createdOrder: Order;
        try {
          const orderEntity = manager.create(Order, {
            orderCode,
            userId,
            eventId: event.id,
            subtotalAmount,
            organizerDiscountAmount,
            platformDiscountAmount,
            voucherCode: appliedVoucherCode,
            totalAmount: finalTotalAmount,
            platformFee,
            organizerNetAmount,
            status: OrderStatus.PENDING,
            paymentMethod: isFreeOrder
              ? FREE_VOUCHER_PAYMENT_METHOD
              : VIETQR_PAYMENT_METHOD,
            paymentRef: null,
            paidAt: null,
            expiresAt: isFreeOrder ? null : expiresAt,
            trafficSource,
            utmSource: dto.utmSource ?? null,
            utmMedium: dto.utmMedium ?? null,
            utmCampaign: dto.utmCampaign ?? null,
            referrer: dto.referrer ?? null,
            sessionKey: dto.sessionKey ?? null,
          });
          createdOrder = await manager.save(Order, orderEntity);
        } catch (error) {
          if (isDuplicateEntryError(error)) {
            throw new ConflictException(
              'Không thể sinh mã đơn hàng, vui lòng thử lại',
            );
          }
          throw error;
        }

        const itemEntities = orderItemsToCreate.map((item) =>
          manager.create(OrderItem, {
            orderId: createdOrder.id,
            ...item,
          }),
        );
        await manager.save(OrderItem, itemEntities);

        if (reservedVoucher) {
          await this.vouchersService.bindVoucherCodeToOrder(manager, {
            voucherCodeEntity: reservedVoucher.voucherCodeEntity,
            orderId: createdOrder.id,
            userId,
            discountAmount: reservedVoucher.pricing.discountAmount,
            immediatePaid: isFreeOrder,
          });
        }

        if (isFreeOrder) {
          const fulfilled = await this.fulfillment.fulfillOrderPayment(
            manager,
            createdOrder,
            FREE_VOUCHER_PAYMENT_METHOD,
            `FREE-${orderCode}`,
          );
          return fulfilled.order;
        }

        return createdOrder;
      });
    } catch (error) {
      await this.orderHoldService.releaseHolds(orderCode, tierIds);
      throw error;
    }

    if (savedOrder.status === OrderStatus.PAID) {
      await this.orderHoldService.releaseHolds(orderCode, tierIds);
      void this.analyticsService.recordPurchaseEvent({
        orderId: savedOrder.id,
        eventId: savedOrder.eventId,
        trafficSource: savedOrder.trafficSource,
        utmSource: savedOrder.utmSource,
        utmMedium: savedOrder.utmMedium,
        utmCampaign: savedOrder.utmCampaign,
        sessionKey: savedOrder.sessionKey,
      });
      void this.orderMailService.sendOrderConfirmationEmail(savedOrder.id);
    }

    const detailQuery = this.fulfillment
      .createOrderQuery()
      .where('order.id = :id', { id: savedOrder.id });
    if (savedOrder.status === OrderStatus.PAID) {
      detailQuery.leftJoinAndSelect('order.tickets', 'tickets');
    }
    const detail = await detailQuery.getOne();

    return {
      message:
        savedOrder.status === OrderStatus.PAID
          ? 'Đặt vé miễn phí thành công và đã xuất vé QR'
          : 'Tạo đơn hàng thành công',
      order: this.fulfillment.withRemainingSeconds(detail ?? savedOrder),
    };
  }

  async cancelOrder(orderCode: string, userId: number) {
    const normalizedCode = orderCode.trim();

    const { cancelled, tierIds } = await this.orderRepo.manager.transaction(
      async (manager) => {
        const order = await manager.findOne(Order, {
          where: { orderCode: normalizedCode },
          lock: { mode: 'pessimistic_write' },
        });
        if (!order) {
          throw new NotFoundException('Không tìm thấy đơn hàng');
        }
        if (order.userId !== userId) {
          throw new ForbiddenException('Bạn không có quyền hủy đơn hàng này');
        }
        if (order.status !== OrderStatus.PENDING) {
          throw new BadRequestException(
            'Chỉ có thể hủy đơn hàng đang ở trạng thái chờ thanh toán',
          );
        }

        order.status = OrderStatus.CANCELLED;
        const saved = await manager.save(Order, order);
        await this.vouchersService.releaseOrderVoucher(manager, saved.id);
        const ids = await this.fulfillment.getOrderTierIds(manager, saved.id);

        return {
          cancelled: saved,
          tierIds: ids,
        };
      },
    );

    await this.orderHoldService.releaseHolds(cancelled.orderCode, tierIds);
    void this.fulfillment.recordOrderCancellationLog(
      userId,
      cancelled.orderCode,
    );

    return {
      message: 'Đã hủy đơn hàng',
      order: this.fulfillment.withRemainingSeconds(cancelled),
    };
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async expirePendingOrders(): Promise<void> {
    const now = new Date();
    const expiredCandidates = await this.orderRepo
      .createQueryBuilder('order')
      .select(['order.id'])
      .where('order.status = :pending', { pending: OrderStatus.PENDING })
      .andWhere('order.expiresAt IS NOT NULL')
      .andWhere('order.expiresAt < :now', { now })
      .orderBy('order.id', 'ASC')
      .limit(EXPIRE_PENDING_BATCH_SIZE)
      .getMany();

    if (expiredCandidates.length === 0) return;

    let cancelledCount = 0;
    const holdsToRelease: Array<{ orderCode: string; tierIds: number[] }> = [];

    for (const candidate of expiredCandidates) {
      const released = await this.orderRepo.manager.transaction(
        async (manager) => {
          const order = await manager.findOne(Order, {
            where: { id: candidate.id },
            lock: { mode: 'pessimistic_write' },
          });
          if (
            !order ||
            order.status !== OrderStatus.PENDING ||
            !order.expiresAt ||
            order.expiresAt.getTime() >= Date.now()
          ) {
            return null;
          }

          order.status = OrderStatus.CANCELLED;
          await manager.save(Order, order);
          await this.vouchersService.releaseOrderVoucher(manager, order.id);
          const ids = await this.fulfillment.getOrderTierIds(manager, order.id);
          return { orderCode: order.orderCode, tierIds: ids };
        },
      );

      if (released) {
        cancelledCount += 1;
        holdsToRelease.push(released);
      }
    }

    for (const hold of holdsToRelease) {
      await this.orderHoldService.releaseHolds(hold.orderCode, hold.tierIds);
    }

    if (cancelledCount > 0) {
      this.logger.log(`Cancelled ${cancelledCount} expired pending order(s)`);
    }
  }
}
