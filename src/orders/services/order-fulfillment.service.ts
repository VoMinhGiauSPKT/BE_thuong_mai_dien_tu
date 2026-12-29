import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  Repository,
  type EntityManager,
  type SelectQueryBuilder,
} from 'typeorm';
import { isDuplicateEntryError } from '../../common/utils/db-error.util.js';
import {
  SecurityEventType,
  SecurityLogSeverity,
} from '../../dashboard/enums/security-event-type.enum.js';
import { SecurityLogService } from '../../dashboard/security-log.service.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../../tickets/enums/ticket-status.enum.js';
import { calculateIntegerFeeBreakdown } from '../../vouchers/vouchers.pricing.js';
import { VouchersService } from '../../vouchers/vouchers.service.js';
import { CreateOrderDto } from '../dto/create-order.dto.js';
import { OrderItem } from '../entities/order-item.entity.js';
import { Order } from '../entities/order.entity.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import {
  DEFAULT_ORDER_HOLD_MINUTES,
  SUSPICIOUS_CANCEL_THRESHOLD,
  SUSPICIOUS_CANCEL_WINDOW_HOURS,
} from '../orders.constants.js';

@Injectable()
export class OrderFulfillmentService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly configService: ConfigService,
    private readonly securityLogService: SecurityLogService,
    private readonly vouchersService: VouchersService,
  ) {}

  getHoldDurationMs(): number {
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

  computeRemainingSeconds(
    status: OrderStatus,
    expiresAt: Date | null,
  ): number | null {
    if (status !== OrderStatus.PENDING) return 0;
    if (!expiresAt) return null;
    return Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
  }

  withRemainingSeconds(order: Order) {
    return Object.assign(order, {
      remainingSeconds: this.computeRemainingSeconds(
        order.status,
        order.expiresAt,
      ),
    });
  }

  assertEventOpenForSale(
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

  assertTiersAvailable(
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

  async getOrderTierIds(
    manager: EntityManager,
    orderId: number,
  ): Promise<number[]> {
    const items = await manager.find(OrderItem, {
      where: { orderId },
      select: { ticketTierId: true },
    });
    return items.map((item) => item.ticketTierId);
  }

  async recordOrderCancellationLog(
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
      // Non-blocking audit log
    }
  }

  calculateFeeBreakdown(billableAmount: number) {
    return calculateIntegerFeeBreakdown(billableAmount);
  }

  async fulfillOrderPayment(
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

  generateOrderCode(): string {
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

  createOrderQuery(includeUser = false): SelectQueryBuilder<Order> {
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
}
