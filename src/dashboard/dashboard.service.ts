import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderStatus } from '../orders/enums/order-status.enum.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../tickets/enums/ticket-status.enum.js';
import {
  DEFAULT_DASHBOARD_DAYS,
  TOP_EVENTS_LIMIT,
} from './dashboard.constants.js';
import {
  GetAdminDashboardQueryDto,
  GetOrganizerDashboardQueryDto,
} from './dto/get-dashboard-query.dto.js';
import { SystemMetricsService } from './system-metrics.service.js';

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
    private readonly metricsService: SystemMetricsService,
  ) {}

  private buildDateRange(days: number): { startDate: Date; labels: string[] } {
    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - (days - 1));

    const labels: string[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      labels.push(`${y}-${m}-${day}`);
    }

    return { startDate, labels };
  }

  private toPercent(numerator: number, denominator: number): number {
    if (denominator <= 0) return 0;
    return Number(((numerator / denominator) * 100).toFixed(2));
  }

  getSystemHealth() {
    return this.metricsService.getHealthSummary();
  }

  // API 1: Admin — Tổng quan Kinh doanh & Giao dịch
  async getAdminOverview(query: GetAdminDashboardQueryDto) {
    const days = query.days ?? DEFAULT_DASHBOARD_DAYS;
    const { startDate, labels } = this.buildDateRange(days);

    const [
      ordersAggRaw,
      pendingEventsCount,
      viewsRaw,
      ticketsAggRaw,
      repeatRaw,
      revenueRows,
      categoryRows,
      topEventsRows,
      settlementRows,
    ] = await Promise.all([
      this.orderRepo
        .createQueryBuilder('order')
        .select([
          'COUNT(order.id) AS totalOrdersCreated',
          'COALESCE(SUM(order.totalAmount), 0) AS grossRevenue',
          `SUM(CASE WHEN order.status = :paid THEN 1 ELSE 0 END) AS paidOrdersCount`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.platformFee ELSE 0 END), 0) AS platformFee`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.organizerNetAmount ELSE 0 END), 0) AS organizerNetTotal`,
          `COALESCE(AVG(CASE WHEN order.status = :paid AND order.paidAt IS NOT NULL THEN TIMESTAMPDIFF(SECOND, order.createdAt, order.paidAt) END), 0) AS avgOrderCycleSeconds`,
        ])
        .where('order.createdAt >= :startDate', { startDate })
        .setParameter('paid', OrderStatus.PAID)
        .getRawOne<Record<string, string>>(),

      this.eventRepo.countBy({ status: EventStatus.PENDING_APPROVAL }),

      this.eventRepo
        .createQueryBuilder('event')
        .select('COALESCE(SUM(event.viewCount), 0)', 'totalViews')
        .getRawOne<{ totalViews: string }>(),

      this.ticketRepo
        .createQueryBuilder('ticket')
        .select([
          'COUNT(ticket.id) AS totalTicketsSold',
          `SUM(CASE WHEN ticket.status = :used THEN 1 ELSE 0 END) AS totalCheckedIn`,
        ])
        .where('ticket.status IN (:...sold)', {
          sold: [TicketStatus.VALID, TicketStatus.USED],
        })
        .setParameter('used', TicketStatus.USED)
        .getRawOne<{ totalTicketsSold: string; totalCheckedIn: string }>(),

      this.orderRepo
        .createQueryBuilder('order')
        .select('order.userId', 'userId')
        .addSelect('COUNT(order.id)', 'cnt')
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .groupBy('order.userId')
        .getRawMany<{ userId: string; cnt: string }>(),

      this.orderRepo
        .createQueryBuilder('order')
        .select([
          `DATE_FORMAT(order.createdAt, '%Y-%m-%d') AS date`,
          'COALESCE(SUM(order.totalAmount), 0) AS grossRevenue',
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.platformFee ELSE 0 END), 0) AS platformFee`,
          'COUNT(order.id) AS ordersCount',
        ])
        .where('order.createdAt >= :startDate', { startDate })
        .setParameter('paid', OrderStatus.PAID)
        .groupBy(`DATE_FORMAT(order.createdAt, '%Y-%m-%d')`)
        .getRawMany<Record<string, string>>(),

      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .innerJoin('event.category', 'category')
        .leftJoin('order.items', 'item')
        .select([
          'category.name AS categoryName',
          'COALESCE(SUM(item.subtotal), 0) AS revenue',
          'COALESCE(SUM(item.quantity), 0) AS ticketsSold',
        ])
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .groupBy('category.id')
        .addGroupBy('category.name')
        .orderBy('revenue', 'DESC')
        .getRawMany<{
          categoryName: string;
          revenue: string;
          ticketsSold: string;
        }>(),

      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .leftJoin('order.items', 'item')
        .select([
          'event.id AS id',
          'event.title AS title',
          'COALESCE(SUM(item.subtotal), 0) AS revenue',
          'COALESCE(SUM(item.quantity), 0) AS ticketsSold',
        ])
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .groupBy('event.id')
        .addGroupBy('event.title')
        .orderBy('revenue', 'DESC')
        .limit(TOP_EVENTS_LIMIT)
        .getRawMany<{
          id: string;
          title: string;
          revenue: string;
          ticketsSold: string;
        }>(),

      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .innerJoin('event.organizer', 'organizer')
        .select([
          'organizer.id AS organizerId',
          `COALESCE(organizer.organizationName, organizer.fullName) AS organizerName`,
          'COUNT(DISTINCT event.id) AS eventsCount',
          'COALESCE(SUM(order.totalAmount), 0) AS grossSales',
          'COALESCE(SUM(order.platformFee), 0) AS platformFee',
          'COALESCE(SUM(order.organizerNetAmount), 0) AS netPayout',
        ])
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .groupBy('organizer.id')
        .addGroupBy('organizer.organizationName')
        .addGroupBy('organizer.fullName')
        .orderBy('grossSales', 'DESC')
        .getRawMany<Record<string, string>>(),
    ]);

    const grossRevenue = Number(ordersAggRaw?.grossRevenue ?? 0);
    const netRevenue = Number(ordersAggRaw?.netRevenue ?? 0);
    const platformFee = Number(ordersAggRaw?.platformFee ?? 0);
    const organizerNetTotal = Number(ordersAggRaw?.organizerNetTotal ?? 0);
    const totalOrdersCreated = Number(ordersAggRaw?.totalOrdersCreated ?? 0);
    const paidOrdersCount = Number(ordersAggRaw?.paidOrdersCount ?? 0);
    const avgOrderCycleSeconds = Math.round(
      Number(ordersAggRaw?.avgOrderCycleSeconds ?? 0),
    );
    const totalViews = Number(viewsRaw?.totalViews ?? 0);
    const totalTicketsSold = Number(ticketsAggRaw?.totalTicketsSold ?? 0);
    const totalCheckedIn = Number(ticketsAggRaw?.totalCheckedIn ?? 0);

    const totalBuyers = repeatRaw.length;
    const repeatBuyers = repeatRaw.filter((r) => Number(r.cnt) >= 2).length;
    const paymentSuccessRate = this.toPercent(
      paidOrdersCount,
      totalOrdersCreated,
    );

    const revenueMap = new Map(revenueRows.map((row) => [row.date, row]));
    const revenueChart = labels.map((date) => {
      const row = revenueMap.get(date);
      return {
        date,
        grossRevenue: Number(row?.grossRevenue ?? 0),
        netRevenue: Number(row?.netRevenue ?? 0),
        platformFee: Number(row?.platformFee ?? 0),
        ordersCount: Number(row?.ordersCount ?? 0),
      };
    });

    return {
      days,
      kpis: {
        grossRevenue,
        netRevenue,
        platformFee,
        organizerNetTotal,
        aov:
          paidOrdersCount > 0
            ? Number((netRevenue / paidOrdersCount).toFixed(2))
            : 0,
        pendingEventsCount,
        totalTicketsSold,
        totalCheckedIn,
      },
      funnel: {
        totalViews,
        totalOrdersCreated,
        paidOrdersCount,
        conversionRate: this.toPercent(paidOrdersCount, totalViews),
        abandonmentRate:
          totalOrdersCreated > 0
            ? Number((100 - paymentSuccessRate).toFixed(2))
            : 0,
        paymentSuccessRate,
        repeatPurchaseRate: this.toPercent(repeatBuyers, totalBuyers),
        avgOrderCycleSeconds,
      },
      revenueChart,
      categoryBreakdown: categoryRows.map((row) => ({
        categoryName: row.categoryName,
        revenue: Number(row.revenue),
        ticketsSold: Number(row.ticketsSold),
      })),
      topEvents: topEventsRows.map((row) => ({
        id: Number(row.id),
        title: row.title,
        revenue: Number(row.revenue),
        ticketsSold: Number(row.ticketsSold),
      })),
      organizerSettlements: settlementRows.map((row) => ({
        organizerId: Number(row.organizerId),
        organizerName: row.organizerName,
        eventsCount: Number(row.eventsCount),
        grossSales: Number(row.grossSales),
        platformFee: Number(row.platformFee),
        netPayout: Number(row.netPayout),
      })),
    };
  }

  // API 3: Organizer — Tổng quan Doanh thu & Sự kiện của chính mình
  async getOrganizerOverview(
    organizerId: number,
    query: GetOrganizerDashboardQueryDto,
  ) {
    const days = query.days ?? DEFAULT_DASHBOARD_DAYS;
    const { startDate, labels } = this.buildDateRange(days);

    if (query.eventId !== undefined) {
      const target = await this.eventRepo.findOne({
        where: { id: query.eventId },
        select: { id: true, organizerId: true },
      });
      if (!target) {
        throw new NotFoundException('Không tìm thấy sự kiện');
      }
      if (target.organizerId !== organizerId) {
        throw new ForbiddenException(
          'Bạn không có quyền xem thống kê sự kiện này',
        );
      }
    }

    const orderQb = this.orderRepo
      .createQueryBuilder('order')
      .innerJoin('order.event', 'event')
      .where('event.organizerId = :organizerId', { organizerId });

    if (query.eventId !== undefined) {
      orderQb.andWhere('order.eventId = :eventId', { eventId: query.eventId });
    }

    const eventQb = this.eventRepo
      .createQueryBuilder('event')
      .where('event.organizerId = :organizerId', { organizerId });

    if (query.eventId !== undefined) {
      eventQb.andWhere('event.id = :eventId', { eventId: query.eventId });
    }

    const [
      ordersAggRaw,
      viewsRaw,
      ticketsAggRaw,
      revenueRows,
      tierRows,
      organizerEvents,
    ] = await Promise.all([
      orderQb
        .clone()
        .andWhere('order.createdAt >= :startDate', { startDate })
        .select([
          'COUNT(order.id) AS totalOrdersCreated',
          `SUM(CASE WHEN order.status = :paid THEN 1 ELSE 0 END) AS paidOrdersCount`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.platformFee ELSE 0 END), 0) AS platformFee`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.organizerNetAmount ELSE 0 END), 0) AS netPayout`,
        ])
        .setParameter('paid', OrderStatus.PAID)
        .getRawOne<Record<string, string>>(),

      eventQb
        .clone()
        .select('COALESCE(SUM(event.viewCount), 0)', 'totalViews')
        .getRawOne<{ totalViews: string }>(),

      this.ticketRepo
        .createQueryBuilder('ticket')
        .innerJoin('ticket.event', 'event')
        .where('event.organizerId = :organizerId', { organizerId })
        .andWhere(
          query.eventId !== undefined ? 'ticket.eventId = :eventId' : '1=1',
          { eventId: query.eventId },
        )
        .andWhere('ticket.status IN (:...sold)', {
          sold: [TicketStatus.VALID, TicketStatus.USED],
        })
        .select([
          'COUNT(ticket.id) AS totalTicketsSold',
          `SUM(CASE WHEN ticket.status = :used THEN 1 ELSE 0 END) AS totalCheckedIn`,
        ])
        .setParameter('used', TicketStatus.USED)
        .getRawOne<{ totalTicketsSold: string; totalCheckedIn: string }>(),

      orderQb
        .clone()
        .leftJoin('order.items', 'item')
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .andWhere('order.createdAt >= :startDate', { startDate })
        .select([
          `DATE_FORMAT(order.createdAt, '%Y-%m-%d') AS date`,
          'COALESCE(SUM(item.subtotal), 0) AS revenue',
          'COALESCE(SUM(item.quantity), 0) AS ticketsSold',
        ])
        .groupBy(`DATE_FORMAT(order.createdAt, '%Y-%m-%d')`)
        .getRawMany<Record<string, string>>(),

      this.ticketTierRepo
        .createQueryBuilder('tier')
        .innerJoin('tier.event', 'event')
        .where('event.organizerId = :organizerId', { organizerId })
        .andWhere(
          query.eventId !== undefined ? 'tier.eventId = :eventId' : '1=1',
          { eventId: query.eventId },
        )
        .select([
          'tier.name AS tierName',
          'COALESCE(SUM(tier.soldQuantity), 0) AS soldQuantity',
          'COALESCE(SUM(tier.totalQuantity), 0) AS totalQuantity',
          'COALESCE(SUM(tier.soldQuantity * tier.price), 0) AS revenue',
        ])
        .groupBy('tier.name')
        .orderBy('soldQuantity', 'DESC')
        .getRawMany<Record<string, string>>(),

      this.eventRepo.find({
        where: { organizerId },
        select: { id: true, title: true, status: true },
        order: { createdAt: 'DESC' },
      }),
    ]);

    const eventIds = organizerEvents.map((e) => e.id);
    const [eventTierStats, eventOrderStats, eventCheckInStats] =
      eventIds.length > 0
        ? await Promise.all([
            this.ticketTierRepo
              .createQueryBuilder('tier')
              .select('tier.eventId', 'eventId')
              .addSelect('COALESCE(SUM(tier.soldQuantity), 0)', 'soldQuantity')
              .addSelect(
                'COALESCE(SUM(tier.totalQuantity), 0)',
                'totalQuantity',
              )
              .where('tier.eventId IN (:...eventIds)', { eventIds })
              .groupBy('tier.eventId')
              .getRawMany<{
                eventId: string;
                soldQuantity: string;
                totalQuantity: string;
              }>(),
            this.orderRepo
              .createQueryBuilder('order')
              .select('order.eventId', 'eventId')
              .addSelect('COALESCE(SUM(order.totalAmount), 0)', 'revenue')
              .addSelect(
                'COALESCE(SUM(order.organizerNetAmount), 0)',
                'netPayout',
              )
              .where('order.eventId IN (:...eventIds)', { eventIds })
              .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
              .groupBy('order.eventId')
              .getRawMany<{
                eventId: string;
                revenue: string;
                netPayout: string;
              }>(),
            this.ticketRepo
              .createQueryBuilder('ticket')
              .select('ticket.eventId', 'eventId')
              .addSelect('COUNT(ticket.id)', 'checkedInCount')
              .where('ticket.eventId IN (:...eventIds)', { eventIds })
              .andWhere('ticket.status = :used', { used: TicketStatus.USED })
              .groupBy('ticket.eventId')
              .getRawMany<{ eventId: string; checkedInCount: string }>(),
          ])
        : [[], [], []];

    const tierMap = new Map(eventTierStats.map((r) => [Number(r.eventId), r]));
    const orderMap = new Map(
      eventOrderStats.map((r) => [Number(r.eventId), r]),
    );
    const checkInMap = new Map(
      eventCheckInStats.map((r) => [
        Number(r.eventId),
        Number(r.checkedInCount),
      ]),
    );

    const netRevenue = Number(ordersAggRaw?.netRevenue ?? 0);
    const platformFee = Number(ordersAggRaw?.platformFee ?? 0);
    const netPayout = Number(ordersAggRaw?.netPayout ?? 0);
    const totalOrdersCreated = Number(ordersAggRaw?.totalOrdersCreated ?? 0);
    const paidOrdersCount = Number(ordersAggRaw?.paidOrdersCount ?? 0);
    const totalViews = Number(viewsRaw?.totalViews ?? 0);
    const totalTicketsSold = Number(ticketsAggRaw?.totalTicketsSold ?? 0);
    const totalCheckedIn = Number(ticketsAggRaw?.totalCheckedIn ?? 0);
    const paymentSuccessRate = this.toPercent(
      paidOrdersCount,
      totalOrdersCreated,
    );

    const revenueMap = new Map(revenueRows.map((row) => [row.date, row]));
    const revenueChart = labels.map((date) => {
      const row = revenueMap.get(date);
      return {
        date,
        revenue: Number(row?.revenue ?? 0),
        ticketsSold: Number(row?.ticketsSold ?? 0),
      };
    });

    return {
      days,
      kpis: {
        netRevenue,
        platformFee,
        netPayout,
        aov:
          paidOrdersCount > 0
            ? Number((netRevenue / paidOrdersCount).toFixed(2))
            : 0,
        totalTicketsSold,
        totalCheckedIn,
        checkInRate: this.toPercent(totalCheckedIn, totalTicketsSold),
      },
      funnel: {
        totalViews,
        totalOrdersCreated,
        paidOrdersCount,
        conversionRate: this.toPercent(paidOrdersCount, totalViews),
        abandonmentRate:
          totalOrdersCreated > 0
            ? Number((100 - paymentSuccessRate).toFixed(2))
            : 0,
      },
      revenueChart,
      tierBreakdown: tierRows.map((row) => ({
        tierName: row.tierName,
        soldQuantity: Number(row.soldQuantity),
        totalQuantity: Number(row.totalQuantity),
        revenue: Number(row.revenue),
      })),
      eventsTable: organizerEvents.map((ev) => ({
        id: ev.id,
        title: ev.title,
        status: ev.status,
        soldQuantity: Number(tierMap.get(ev.id)?.soldQuantity ?? 0),
        totalQuantity: Number(tierMap.get(ev.id)?.totalQuantity ?? 0),
        checkedInCount: checkInMap.get(ev.id) ?? 0,
        revenue: Number(orderMap.get(ev.id)?.revenue ?? 0),
        netPayout: Number(orderMap.get(ev.id)?.netPayout ?? 0),
      })),
    };
  }
}
