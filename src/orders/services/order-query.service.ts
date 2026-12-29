import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserRole } from '../../common/enums/user-role.enum.js';
import { paginateQuery, toLikePattern } from '../../common/utils/query.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { GetAdminOrdersQueryDto } from '../dto/get-admin-orders-query.dto.js';
import { GetOrdersQueryDto } from '../dto/get-orders-query.dto.js';
import { Order } from '../entities/order.entity.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import { ORDER_SORT_COLUMNS } from '../orders.constants.js';
import { OrderFulfillmentService } from './order-fulfillment.service.js';

@Injectable()
export class OrderQueryService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    private readonly fulfillment: OrderFulfillmentService,
  ) {}

  async getMyOrders(userId: number, query: GetOrdersQueryDto) {
    const qb = this.fulfillment
      .createOrderQuery()
      .where('order.userId = :userId', { userId });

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
      data: result.data.map((order) =>
        this.fulfillment.withRemainingSeconds(order),
      ),
      meta: result.meta,
    };
  }

  async getOrderByCode(orderCode: string, userId: number, userRole: UserRole) {
    const order = await this.fulfillment
      .createOrderQuery(userRole === UserRole.ADMIN)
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

    return this.fulfillment.withRemainingSeconds(order);
  }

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

    const qb = this.fulfillment
      .createOrderQuery(true)
      .where('order.eventId = :eventId', { eventId });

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

  getAdminOrders(query: GetAdminOrdersQueryDto) {
    const qb = this.fulfillment.createOrderQuery(true);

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
