import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../tickets/enums/ticket-status.enum.js';
import { CreateOrderDto } from './dto/create-order.dto.js';
import { GetAdminOrdersQueryDto } from './dto/get-admin-orders-query.dto.js';
import { GetOrdersQueryDto } from './dto/get-orders-query.dto.js';
import { SepayWebhookDto } from './dto/sepay-webhook.dto.js';
import { OrderItem } from './entities/order-item.entity.js';
import { Order } from './entities/order.entity.js';
import { OrderStatus } from './enums/order-status.enum.js';
import {
  DEFAULT_PAYMENT_METHOD,
  ORDER_SORT_COLUMNS,
  PLATFORM_FEE_RATE,
  VIETQR_PAYMENT_METHOD,
} from './orders.constants.js';

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly configService: ConfigService,
    private readonly securityLogService: SecurityLogService,
  ) {}

  private calculateFeeBreakdown(totalAmount: number) {
    const platformFee = Number((totalAmount * PLATFORM_FEE_RATE).toFixed(2));
    const organizerNetAmount = Number((totalAmount - platformFee).toFixed(2));
    return { platformFee, organizerNetAmount };
  }

  private async fulfillOrderPayment(
    manager: EntityManager,
    order: Order,
    paymentMethod: string,
    paymentRef: string,
  ): Promise<Order> {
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

    const { platformFee, organizerNetAmount } = this.calculateFeeBreakdown(
      Number(order.totalAmount),
    );
    order.platformFee = platformFee;
    order.organizerNetAmount = organizerNetAmount;
    order.status = OrderStatus.PAID;
    order.paymentMethod = paymentMethod;
    order.paymentRef = paymentRef;
    order.paidAt = new Date();
    await manager.save(Order, order);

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

    return order;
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

    const savedOrder = await this.orderRepo.manager.transaction(
      async (manager) => {
        const event = await manager.findOne(Event, {
          where: { id: dto.eventId },
          select: { id: true, status: true, title: true },
        });
        if (!event) {
          throw new NotFoundException('Không tìm thấy sự kiện');
        }
        if (event.status !== EventStatus.PUBLISHED) {
          throw new BadRequestException(
            'Sự kiện hiện không mở bán vé, không thể tạo đơn hàng',
          );
        }

        const tierIds = sortedItems.map((item) => item.ticketTierId);
        const tiers = await manager.find(TicketTier, {
          where: { id: In(tierIds) },
        });

        const tierMap = new Map(tiers.map((tier) => [tier.id, tier]));
        let totalAmount = 0;

        const orderItemsToCreate: Array<{
          ticketTierId: number;
          tierName: string;
          unitPrice: number;
          quantity: number;
          subtotal: number;
        }> = [];

        for (const item of sortedItems) {
          const tier = tierMap.get(item.ticketTierId);
          if (!tier || tier.eventId !== event.id) {
            throw new BadRequestException(
              `Vùng vé #${item.ticketTierId} không thuộc sự kiện này`,
            );
          }

          const available = tier.totalQuantity - tier.soldQuantity;
          if (available < item.quantity) {
            throw new BadRequestException(
              `Vùng vé "${tier.name}" chỉ còn ${available} vé, không đủ số lượng yêu cầu`,
            );
          }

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

        let createdOrder: Order;
        const { platformFee, organizerNetAmount } =
          this.calculateFeeBreakdown(totalAmount);
        try {
          const orderEntity = manager.create(Order, {
            orderCode: this.generateOrderCode(),
            userId,
            eventId: event.id,
            totalAmount,
            platformFee,
            organizerNetAmount,
            status: OrderStatus.PENDING,
            paymentMethod: DEFAULT_PAYMENT_METHOD,
            paymentRef: null,
            paidAt: null,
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

        return createdOrder;
      },
    );

    const detail = await this.createOrderQuery()
      .where('order.id = :id', { id: savedOrder.id })
      .getOne();

    return {
      message: 'Tạo đơn hàng thành công',
      order: detail ?? savedOrder,
    };
  }

  // API 2: Giả lập thanh toán thành công (Mock Payment) -> PAID + cộng soldQuantity + sinh vé QR
  async payMockOrder(orderCode: string, userId: number) {
    const normalizedCode = orderCode.trim();

    const paidOrder = await this.orderRepo.manager.transaction(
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

        return this.fulfillOrderPayment(
          manager,
          order,
          DEFAULT_PAYMENT_METHOD,
          `MOCK-${randomBytes(4).toString('hex').toUpperCase()}`,
        );
      },
    );

    const detail = await this.createOrderQuery()
      .leftJoinAndSelect('order.tickets', 'tickets')
      .where('order.id = :id', { id: paidOrder.id })
      .getOne();

    return {
      message: 'Thanh toán thành công và đã xuất vé QR',
      order: detail ?? paidOrder,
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

    return this.orderRepo.manager.transaction(async (manager) => {
      const order = await manager
        .createQueryBuilder(Order, 'order')
        .setLock('pessimistic_write')
        .where("REPLACE(UPPER(order.orderCode), '-', '') = :code", {
          code: matchedCode,
        })
        .getOne();

      if (!order) {
        return { success: true, message: 'Order not found' };
      }

      if (order.status === OrderStatus.PAID) {
        return { success: true, message: 'Already paid' };
      }

      if (order.status !== OrderStatus.PENDING) {
        return { success: true, message: `Order status is ${order.status}` };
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
        return { success: true, message: 'Transfer amount is insufficient' };
      }

      await this.fulfillOrderPayment(
        manager,
        order,
        VIETQR_PAYMENT_METHOD,
        String(payload.referenceCode || payload.id || ''),
      );

      return { success: true };
    });
  }

  // API 3: Hủy đơn hàng PENDING của chính mình
  async cancelOrder(orderCode: string, userId: number) {
    const normalizedCode = orderCode.trim();

    const cancelled = await this.orderRepo.manager.transaction(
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
        return manager.save(Order, order);
      },
    );

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentCancelCount = await this.orderRepo
      .createQueryBuilder('o')
      .where('o.userId = :userId', { userId })
      .andWhere('o.status = :cancelled', { cancelled: OrderStatus.CANCELLED })
      .andWhere('o.updatedAt >= :since24h', { since24h })
      .getCount();

    void this.securityLogService.logEvent({
      eventType:
        recentCancelCount >= 3
          ? SecurityEventType.SUSPICIOUS_CANCEL_SPIKE
          : SecurityEventType.ORDER_CANCELLED,
      severity:
        recentCancelCount >= 3
          ? SecurityLogSeverity.CRITICAL
          : SecurityLogSeverity.INFO,
      userId,
      targetCode: cancelled.orderCode,
      detail:
        recentCancelCount >= 3
          ? `Phát hiện hủy đơn bất thường: User #${userId} đã hủy ${recentCancelCount} đơn trong 24h (đơn mới nhất: ${cancelled.orderCode})`
          : `Người dùng #${userId} hủy đơn hàng chờ thanh toán ${cancelled.orderCode}`,
    });

    return {
      message: 'Đã hủy đơn hàng',
      order: cancelled,
    };
  }

  // API 4: Lịch sử đơn hàng của user hiện tại
  getMyOrders(userId: number, query: GetOrdersQueryDto) {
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

    return paginateQuery(
      qb,
      query,
      ORDER_SORT_COLUMNS,
      'order.createdAt',
      'DESC',
    );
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

    return order;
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
}
