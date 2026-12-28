import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  Repository,
  type EntityManager,
  type SelectQueryBuilder,
} from 'typeorm';
import { UserRole } from '../common/enums/user-role.enum.js';
import { isDuplicateEntryError } from '../common/utils/db-error.util.js';
import { paginateQuery, toLikePattern } from '../common/utils/query.util.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../dashboard/enums/security-event-type.enum.js';
import { SecurityLogService } from '../dashboard/security-log.service.js';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import {
  OrderHoldService,
  type HoldReservationItem,
} from '../redis/order-hold.service.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../tickets/enums/ticket-status.enum.js';
import { calculateIntegerFeeBreakdown } from '../vouchers/vouchers.pricing.js';
import { VouchersService } from '../vouchers/vouchers.service.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { GetAdminOrdersQueryDto } from './dto/get-admin-orders-query.dto.js';
import { GetOrdersQueryDto } from './dto/get-orders-query.dto.js';
import { SepayWebhookDto } from './dto/sepay-webhook.dto.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';
import { OrderStatus } from './enums/order-status.enum.js';
import {
  DEFAULT_ORDER_HOLD_MINUTES,
  DEFAULT_PAYMENT_METHOD,
  EXPIRE_PENDING_BATCH_SIZE,
  FREE_VOUCHER_PAYMENT_METHOD,
  ORDER_SORT_COLUMNS,
  SUSPICIOUS_CANCEL_THRESHOLD,
  SUSPICIOUS_CANCEL_WINDOW_HOURS,
  VIETQR_PAYMENT_METHOD,
} from './orders.constants.js';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly configService: ConfigService,
    private readonly orderHoldService: OrderHoldService,
    private readonly securityLogService: SecurityLogService,
    private readonly vouchersService: VouchersService,
  ) {}

  private getHoldDurationMs(): number {
    const raw = Number(
      this.configService.get<string>(
        'ORDER_HOLD_MINUTES',
        String(DEFAULT_ORDER_HOLD_MINUTES),
      ),
    );
    const minutes =
      Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_ORDER_HOLD_MINUTES;
    return Math.round(minutes * 60 * 1000);
  }

  private computeRemainingSeconds(
    status: OrderStatus,
    expiresAt: Date | null,
  ): number | null {
    if (status !== OrderStatus.PENDING) return 0;
    if (!expiresAt) return null;
    return Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
  }

  private withRemainingSeconds(order: Order) {
    return Object.assign(order, {
      remainingSeconds: this.computeRemainingSeconds(
        order.status,
        order.expiresAt,
      ),
    });
  }

  private assertEventOpenForSale(
    event: Pick<Event, 'id' | 'status' | 'startTime' | 'endTime'> | null,
    throwNotFound = false,
  ): asserts event is Pick<Event, 'id' | 'status' | 'startTime' | 'endTime'> {
    if (!event) {
      if (throwNotFound) {
        throw new NotFoundException('Không tìm thấy sự kiện');
      }
      throw new BadRequestException(
        'Sự kiện hiện không mở bán vé, không thể tạo đơn hàng',
      );
    }
    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException(
        event.status === EventStatus.COMPLETED
          ? 'Sự kiện đã kết thúc, không thể mua vé'
          : 'Sự kiện hiện không mở bán vé, không thể tạo đơn hàng',
      );
    }
    const now = Date.now();
    const startMs = new Date(event.startTime).getTime();
    const endMs = new Date(event.endTime).getTime();
    if (!Number.isNaN(endMs) && now >= endMs) {
      throw new BadRequestException('Sự kiện đã kết thúc, không thể mua vé');
    }
    if (!Number.isNaN(startMs) && now >= startMs) {
      throw new BadRequestException(
        'Sự kiện đang diễn ra, đã ngừng mở bán vé',
      );
    }
  }

  private assertTiersAvailable(
    tierMap: Map<number, TicketTier>,
    items: CreateOrderDto['items'],
    eventId?: number,
  ): void {
    for (const item of items) {
      const tier = tierMap.get(item.ticketTierId);
      if (eventId !== undefined && (!tier || tier.eventId !== eventId)) {
        throw new BadRequestException(
          `Vùng vé #${item.ticketTierId} không thuộc sự kiện này`,
        );
      }

      const dbAvailable = tier
        ? Math.max(0, tier.totalQuantity - tier.soldQuantity)
        : 0;
      if (!tier || dbAvailable < item.quantity) {
        throw new BadRequestException(
          `Vùng vé "${tier?.name ?? `#${item.ticketTierId}`}" chỉ còn ${dbAvailable} vé, không đủ số lượng yêu cầu`,
        );
      }
    }
  }

  private async getOrderTierIds(
    manager: EntityManager,
    orderId: number,
  ): Promise<number[]> {
    const items = await manager.find(OrderItem, {
      where: { orderId },
      select: { ticketTierId: true },
    });
    return items.map((item) => item.ticketTierId);
  }

  private async recordOrderCancellationLog(
    userId: number,
    orderCode: string,
  ): Promise<void> {
    try {
      const sinceWindow = new Date(
        Date.now() - SUSPICIOUS_CANCEL_WINDOW_HOURS * 60 * 60 * 1000,
      );
      const recentCancelCount = await this.orderRepo
        .createQueryBuilder('o')
        .where('o.userId = :userId', { userId })
        .andWhere('o.status = :cancelled', { cancelled: OrderStatus.CANCELLED })
        .andWhere('o.updatedAt >= :sinceWindow', { sinceWindow })
        .getCount();

      const isSuspicious = recentCancelCount >= SUSPICIOUS_CANCEL_THRESHOLD;
      await this.securityLogService.logEvent({
        eventType: isSuspicious
          ? SecurityEventType.SUSPICIOUS_CANCEL_SPIKE
          : SecurityEventType.ORDER_CANCELLED,
        severity: isSuspicious
          ? SecurityLogSeverity.CRITICAL
          : SecurityLogSeverity.INFO,
        userId,
        targetCode: orderCode,
        detail: isSuspicious
          ? `Phát hiện hủy đơn bất thường: User #${userId} đã hủy ${recentCancelCount} đơn trong ${SUSPICIOUS_CANCEL_WINDOW_HOURS}h (đơn mới nhất: ${orderCode})`
          : `Người dùng #${userId} hủy đơn hàng chờ thanh toán ${orderCode}`,
      });
    } catch {
      // Không chặn luồng chính nếu ghi log bảo mật thất bại
    }
  }

  private calculateFeeBreakdown(billableAmount: number) {
    return calculateIntegerFeeBreakdown(billableAmount);
  }

  private async fulfillOrderPayment(
    manager: EntityManager,
    order: Order,
    paymentMethod: string,
    paymentRef: string,
  ): Promise<{ order: Order; tierIds: number[] }> {
    const items = await manager.find(OrderItem, {
      where: { orderId: order.id },
      order: { ticketTierId: 'ASC' },
    });
    if (items.length === 0) {
      throw new BadRequestException('Đơn hàng không có vùng vé nào');
    }

    const tierIds = items.map((item) => item.ticketTierId);
    const tiers = await manager.find(TicketTier, {
      where: { id: In(tierIds) },
      lock: { mode: 'pessimistic_write' },
    });
    const tierMap = new Map(tiers.map((tier) => [tier.id, tier]));

    const ticketsToCreate: Ticket[] = [];
    const updatedTiers: TicketTier[] = [];

    for (const item of items) {
      const tier = tierMap.get(item.ticketTierId);
      if (!tier) {
        throw new BadRequestException(
          `Không tìm thấy vùng vé "${item.tierName}"`,
        );
      }

      const available = tier.totalQuantity - tier.soldQuantity;
      if (available < item.quantity) {
        throw new BadRequestException(
          `Vùng vé "${tier.name}" đã hết hoặc chỉ còn ${available} vé`,
        );
      }

      tier.soldQuantity += item.quantity;
      updatedTiers.push(tier);

      for (let i = 0; i < item.quantity; i++) {
        ticketsToCreate.push(
          manager.create(Ticket, {
            orderId: order.id,
            orderItemId: item.id,
            eventId: order.eventId,
            userId: order.userId,
            ticketTierId: item.ticketTierId,
            ticketCode: this.generateTicketCode(),
            status: TicketStatus.VALID,
            checkedInAt: null,
            checkedInBy: null,
          }),
        );
      }
    }

    if (updatedTiers.length > 0) {
      await manager.save(TicketTier, updatedTiers);
    }

    const subtotalAmount =
      Number(order.subtotalAmount) > 0
        ? Number(order.subtotalAmount)
        : Number(order.totalAmount);
    const billableAmount = Math.max(
      0,
      subtotalAmount - Number(order.organizerDiscountAmount ?? 0),
    );
    const { platformFee, organizerNetAmount } =
      this.calculateFeeBreakdown(billableAmount);
    order.platformFee = platformFee;
    order.organizerNetAmount = organizerNetAmount;
    order.status = OrderStatus.PAID;
    order.paymentMethod = paymentMethod;
    order.paymentRef = paymentRef;
    order.paidAt = new Date();
    await manager.save(Order, order);
    await this.vouchersService.confirmOrderVoucher(manager, order.id);

    try {
      await manager.save(Ticket, ticketsToCreate);
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new ConflictException(
          'Không thể sinh mã vé duy nhất, vui lòng thử lại',
        );
      }
      throw error;
    }

    return { order, tierIds };
  }

  private generateOrderCode(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    return `ORD-${y}${m}${d}-${suffix}`;
  }

  private generateTicketCode(): string {
    return `TCK-${randomBytes(6).toString('hex').toUpperCase()}`;
  }

  private createOrderQuery(includeUser = false): SelectQueryBuilder<Order> {
    const qb = this.orderRepo
      .createQueryBuilder('order')
      .leftJoin('order.event', 'event')
      .addSelect([
        'event.id',
        'event.title',
        'event.slug',
        'event.bannerUrl',
        'event.startTime',
        'event.endTime',
        'event.venueName',
        'event.address',
        'event.city',
      ])
      .leftJoinAndSelect('order.items', 'items');

    if (includeUser) {
      qb.leftJoin('order.user', 'user').addSelect([
        'user.id',
        'user.fullName',
        'user.email',
        'user.phone',
      ]);
    }

    return qb;
  }

  // API 1: Tạo đơn hàng PENDING (chưa cộng soldQuantity, chưa sinh vé)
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

    // Sắp xếp theo ticketTierId tăng dần để tránh deadlock khi khóa nhiều dòng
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
    this.assertEventOpenForSale(event, true);

    const tierIds = sortedItems.map((item) => item.ticketTierId);
    const tiers = await this.orderRepo.manager.find(TicketTier, {
      where: { id: In(tierIds) },
    });
    const tierMap = new Map(tiers.map((tier) => [tier.id, tier]));
    this.assertTiersAvailable(tierMap, sortedItems, event.id);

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

    const orderCode = this.generateOrderCode();
    const expiresAt = new Date(Date.now() + this.getHoldDurationMs());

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
        this.assertEventOpenForSale(freshEvent);

        const freshTiers = await manager.find(TicketTier, {
          where: { id: In(tierIds) },
        });
        const freshTierMap = new Map(freshTiers.map((t) => [t.id, t]));
        this.assertTiersAvailable(freshTierMap, sortedItems);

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
          this.calculateFeeBreakdown(billableAmount);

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
              : DEFAULT_PAYMENT_METHOD,
            paymentRef: null,
            paidAt: null,
            expiresAt: isFreeOrder ? null : expiresAt,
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
          const fulfilled = await this.fulfillOrderPayment(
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
    }

    const detailQuery = this.createOrderQuery().where('order.id = :id', {
      id: savedOrder.id,
    });
    if (savedOrder.status === OrderStatus.PAID) {
      detailQuery.leftJoinAndSelect('order.tickets', 'tickets');
    }
    const detail = await detailQuery.getOne();

    return {
      message:
        savedOrder.status === OrderStatus.PAID
          ? 'Đặt vé miễn phí thành công và đã xuất vé QR'
          : 'Tạo đơn hàng thành công',
      order: this.withRemainingSeconds(detail ?? savedOrder),
    };
  }

  // API 2: Giả lập thanh toán thành công (Mock Payment) -> PAID + cộng soldQuantity + sinh vé QR
  async payMockOrder(orderCode: string, userId: number) {
    const normalizedCode = orderCode.trim();

    const txResult = await this.orderRepo.manager.transaction(
      async (manager) => {
        const order = await manager.findOne(Order, {
          where: { orderCode: normalizedCode },
          lock: { mode: 'pessimistic_write' },
        });
        if (!order) {
          throw new NotFoundException('Không tìm thấy đơn hàng');
        }
        if (order.userId !== userId) {
          throw new ForbiddenException('Bạn không có quyền thanh toán đơn này');
        }
        if (order.status !== OrderStatus.PENDING) {
          throw new BadRequestException(
            'Chỉ có thể thanh toán đơn hàng đang ở trạng thái chờ thanh toán',
          );
        }

        if (order.expiresAt && order.expiresAt.getTime() < Date.now()) {
          order.status = OrderStatus.CANCELLED;
          await manager.save(Order, order);
          await this.vouchersService.releaseOrderVoucher(manager, order.id);
          const tierIds = await this.getOrderTierIds(manager, order.id);
          return {
            expired: true as const,
            order,
            tierIds,
          };
        }

        const fulfilled = await this.fulfillOrderPayment(
          manager,
          order,
          DEFAULT_PAYMENT_METHOD,
          `MOCK-${randomBytes(4).toString('hex').toUpperCase()}`,
        );

        return {
          expired: false as const,
          order: fulfilled.order,
          tierIds: fulfilled.tierIds,
        };
      },
    );

    await this.orderHoldService.releaseHolds(
      txResult.order.orderCode,
      txResult.tierIds,
    );

    if (txResult.expired) {
      throw new BadRequestException(
        'Đơn hàng đã hết hạn thanh toán, vui lòng đặt lại',
      );
    }

    const detail = await this.createOrderQuery()
      .leftJoinAndSelect('order.tickets', 'tickets')
      .where('order.id = :id', { id: txResult.order.id })
      .getOne();

    return {
      message: 'Thanh toán thành công và đã xuất vé QR',
      order: this.withRemainingSeconds(detail ?? txResult.order),
    };
  }

  // Bước 6A: Lấy thông tin thanh toán VietQR động cho đơn hàng
  async getPaymentInfo(orderCode: string, userId: number) {
    const order = await this.orderRepo.findOne({
      where: { orderCode: orderCode.trim() },
      select: {
        id: true,
        orderCode: true,
        userId: true,
        status: true,
        totalAmount: true,
        expiresAt: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Không tìm thấy đơn hàng');
    }
    if (order.userId !== userId) {
      throw new ForbiddenException(
        'Bạn không có quyền xem thông tin thanh toán đơn này',
      );
    }

    const bankId = this.configService.get<string>('VIETQR_BANK_ID', 'TPB');
    const accountNo = this.configService.get<string>('VIETQR_ACCOUNT_NO', '');
    const accountName = this.configService.get<string>(
      'VIETQR_ACCOUNT_NAME',
      '',
    );
    const enableMockPayment =
      this.configService.get<string>('ENABLE_MOCK_PAYMENT', 'false') === 'true';

    const amount = Math.round(Number(order.totalAmount));
    const transferContent = order.orderCode.replace(/-/g, '').toUpperCase();
    const qrUrl = `https://img.vietqr.io/image/${bankId}-${accountNo}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(accountName)}`;

    return {
      orderCode: order.orderCode,
      status: order.status,
      totalAmount: Number(order.totalAmount),
      expiresAt: order.expiresAt,
      remainingSeconds: this.computeRemainingSeconds(
        order.status,
        order.expiresAt,
      ),
      bankId,
      accountNo,
      accountName,
      transferContent,
      qrUrl,
      enableMockPayment,
    };
  }

  // Bước 6A: Webhook nhận biến động số dư tự động từ SePay
  async handleSepayWebhook(
    authHeader: string | undefined,
    payload: SepayWebhookDto,
  ) {
    const expectedKey = this.configService.get<string>('SEPAY_API_KEY', '');
    if (!expectedKey || authHeader !== `Apikey ${expectedKey}`) {
      void this.securityLogService.logEvent({
        eventType: SecurityEventType.PAYMENT_FAILED,
        severity: SecurityLogSeverity.CRITICAL,
        detail: 'SePay Webhook bị từ chối do API Key không hợp lệ',
      });
      throw new UnauthorizedException('API Key không hợp lệ');
    }

    if (payload.transferType !== 'in') {
      return { success: true, message: 'Ignored outgoing transfer' };
    }

    const normalizedContent = (payload.content ?? '')
      .replace(/[-\s]/g, '')
      .toUpperCase();
    const match = normalizedContent.match(/ORD[A-Z0-9]+/);
    if (!match) {
      return { success: true, message: 'Order not found' };
    }

    const matchedCode = match[0];

    const result = await this.orderRepo.manager.transaction(
      async (manager) => {
        const order = await manager
          .createQueryBuilder(Order, 'order')
          .setLock('pessimistic_write')
          .where("REPLACE(UPPER(order.orderCode), '-', '') = :code", {
            code: matchedCode,
          })
          .getOne();

        if (!order) {
          return {
            response: { success: true, message: 'Order not found' },
          };
        }

        if (order.status === OrderStatus.PAID) {
          return {
            response: { success: true, message: 'Already paid' },
          };
        }

        if (order.status !== OrderStatus.PENDING) {
          return {
            response: {
              success: true,
              message: `Order status is ${order.status}`,
            },
          };
        }

        const transferAmount = Number(payload.transferAmount ?? 0);
        if (transferAmount < Number(order.totalAmount)) {
          void this.securityLogService.logEvent({
            eventType: SecurityEventType.PAYMENT_FAILED,
            severity: SecurityLogSeverity.WARNING,
            userId: order.userId,
            targetCode: order.orderCode,
            detail: `Chuyển khoản thiếu tiền cho đơn ${order.orderCode}: nhận ${transferAmount} / cần ${Number(order.totalAmount)}`,
          });
          return {
            response: {
              success: true,
              message: 'Transfer amount is insufficient',
            },
          };
        }

        const fulfilled = await this.fulfillOrderPayment(
          manager,
          order,
          VIETQR_PAYMENT_METHOD,
          String(payload.referenceCode || payload.id || ''),
        );

        return {
          response: { success: true },
          orderCode: fulfilled.order.orderCode,
          tierIds: fulfilled.tierIds,
        };
      },
    );

    if (result.orderCode && result.tierIds) {
      await this.orderHoldService.releaseHolds(
        result.orderCode,
        result.tierIds,
      );
    }

    return result.response;
  }

  // API 3: Hủy đơn hàng PENDING của chính mình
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
        const tierIds = await this.getOrderTierIds(manager, saved.id);

        return {
          cancelled: saved,
          tierIds,
        };
      },
    );

    await this.orderHoldService.releaseHolds(cancelled.orderCode, tierIds);
    void this.recordOrderCancellationLog(userId, cancelled.orderCode);

    return {
      message: 'Đã hủy đơn hàng',
      order: this.withRemainingSeconds(cancelled),
    };
  }

  // API 4: Lịch sử đơn hàng của user hiện tại
  async getMyOrders(userId: number, query: GetOrdersQueryDto) {
    const qb = this.createOrderQuery().where('order.userId = :userId', {
      userId,
    });

    if (query.search) {
      qb.andWhere(
        '(order.orderCode LIKE :searchPattern OR event.title LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    if (query.status?.length) {
      qb.andWhere('order.status IN (:...statuses)', {
        statuses: query.status,
      });
    }

    const result = await paginateQuery(
      qb,
      query,
      ORDER_SORT_COLUMNS,
      'order.createdAt',
      'DESC',
    );

    return {
      data: result.data.map((order) => this.withRemainingSeconds(order)),
      meta: result.meta,
    };
  }

  // API 5: Chi tiết 1 đơn hàng (kèm items và tickets nếu đã PAID)
  async getOrderByCode(orderCode: string, userId: number, userRole: UserRole) {
    const order = await this.createOrderQuery(userRole === UserRole.ADMIN)
      .leftJoinAndSelect('order.tickets', 'tickets')
      .leftJoin('tickets.ticketTier', 'ticketTier')
      .addSelect(['ticketTier.id', 'ticketTier.name'])
      .where('order.orderCode = :orderCode', { orderCode: orderCode.trim() })
      .getOne();

    if (!order) {
      throw new NotFoundException('Không tìm thấy đơn hàng');
    }

    if (order.userId !== userId && userRole !== UserRole.ADMIN) {
      throw new ForbiddenException('Bạn không có quyền xem đơn hàng này');
    }

    return this.withRemainingSeconds(order);
  }

  // API 7: Organizer xem danh sách đơn hàng & doanh thu của sự kiện thuộc mình
  async getOrganizerEventOrders(
    eventId: number,
    organizerId: number,
    query: GetOrdersQueryDto,
  ) {
    const event = await this.eventRepo.findOne({
      where: { id: eventId },
      select: { id: true, organizerId: true },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }
    if (event.organizerId !== organizerId) {
      throw new ForbiddenException(
        'Bạn không có quyền xem đơn hàng của sự kiện này',
      );
    }

    const qb = this.createOrderQuery(true).where('order.eventId = :eventId', {
      eventId,
    });

    if (query.search) {
      qb.andWhere(
        '(order.orderCode LIKE :searchPattern OR user.fullName LIKE :searchPattern OR user.email LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    if (query.status?.length) {
      qb.andWhere('order.status IN (:...statuses)', {
        statuses: query.status,
      });
    }

    const [paginated, statsRaw] = await Promise.all([
      paginateQuery(qb, query, ORDER_SORT_COLUMNS, 'order.createdAt', 'DESC'),
      this.orderRepo
        .createQueryBuilder('order')
        .leftJoin('order.items', 'item')
        .where('order.eventId = :eventId', { eventId })
        .andWhere('order.status = :status', { status: OrderStatus.PAID })
        .select([
          'COUNT(DISTINCT order.id) AS paidOrdersCount',
          'COALESCE(SUM(item.quantity), 0) AS totalTicketsSold',
          'COALESCE(SUM(item.subtotal), 0) AS totalRevenue',
        ])
        .getRawOne<{
          paidOrdersCount: string;
          totalTicketsSold: string;
          totalRevenue: string;
        }>(),
    ]);

    return {
      ...paginated,
      summary: {
        paidOrdersCount: Number(statsRaw?.paidOrdersCount ?? 0),
        totalTicketsSold: Number(statsRaw?.totalTicketsSold ?? 0),
        totalRevenue: Number(statsRaw?.totalRevenue ?? 0),
      },
    };
  }

  // API 8: Admin xem toàn bộ đơn hàng trên sàn
  getAdminOrders(query: GetAdminOrdersQueryDto) {
    const qb = this.createOrderQuery(true);

    if (query.eventId !== undefined) {
      qb.andWhere('order.eventId = :eventId', { eventId: query.eventId });
    }

    if (query.search) {
      qb.andWhere(
        '(order.orderCode LIKE :searchPattern OR event.title LIKE :searchPattern OR user.fullName LIKE :searchPattern OR user.email LIKE :searchPattern)',
        { searchPattern: toLikePattern(query.search) },
      );
    }

    if (query.status?.length) {
      qb.andWhere('order.status IN (:...statuses)', {
        statuses: query.status,
      });
    }

    return paginateQuery(
      qb,
      query,
      ORDER_SORT_COLUMNS,
      'order.createdAt',
      'DESC',
    );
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
          const tierIds = await this.getOrderTierIds(manager, order.id);
          return { orderCode: order.orderCode, tierIds };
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
