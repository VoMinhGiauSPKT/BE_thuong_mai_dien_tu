import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type ObjectLiteral, type SelectQueryBuilder } from 'typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { Event } from '../events/entities/event.entity.js';
import { EventStatus } from '../events/enums/event-status.enum.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderStatus } from '../orders/enums/order-status.enum.js';
import { TicketTier } from '../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../tickets/enums/ticket-status.enum.js';
import {
  DEFAULT_DASHBOARD_DAYS,
  DEFAULT_VIETNAM_CENTER_COORDS,
  FALLBACK_CITY_COORDS,
  RECENT_ALERTS_LIMIT,
  SUSPICIOUS_USERS_LIMIT,
  SUSPICIOUS_USERS_MIN_CANCELS,
  TOP_EVENTS_LIMIT,
} from './dashboard.constants.js';
import {
  GetAdminDashboardQueryDto,
  GetOrganizerDashboardQueryDto,
} from './dto/get-dashboard-query.dto.js';
import { SecurityLog } from './entities/security-log.entity.js';
import { SecurityEventType } from './enums/security-event-type.enum.js';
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
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(SecurityLog)
    private readonly securityLogRepo: Repository<SecurityLog>,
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

  private applyEventFilters<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    alias: string,
    categoryId?: number,
    city?: string,
  ) {
    if (categoryId !== undefined) {
      qb.andWhere(`${alias}.categoryId = :filterCategoryId`, {
        filterCategoryId: categoryId,
      });
    }
    if (city) {
      qb.andWhere(`${alias}.city = :filterCity`, { filterCity: city });
    }
    return qb;
  }

  private buildGeoBreakdown(
    geoOrdersRows: Record<string, string>[],
    geoTicketsRows: Array<{ city: string; ticketsSold: string }>,
  ) {
    const geoTicketMap = new Map(
      geoTicketsRows.map((r) => [r.city, Number(r.ticketsSold ?? 0)]),
    );

    return geoOrdersRows
      .filter((row) => Boolean(row.city))
      .map((row) => {
        const fallback =
          FALLBACK_CITY_COORDS[row.city] ?? DEFAULT_VIETNAM_CENTER_COORDS;
        const lat = Number(row.latitude);
        const lng = Number(row.longitude);
        return {
          city: row.city,
          latitude: Number.isFinite(lat) && lat !== 0 ? lat : fallback[0],
          longitude: Number.isFinite(lng) && lng !== 0 ? lng : fallback[1],
          ordersCount: Number(row.ordersCount ?? 0),
          paidOrdersCount: Number(row.paidOrdersCount ?? 0),
          cancelledOrdersCount: Number(row.cancelledOrdersCount ?? 0),
          ticketsSold: geoTicketMap.get(row.city) ?? 0,
          revenue: Number(row.revenue ?? 0),
        };
      });
  }

  private buildSafetySummary(params: {
    cancelRate: number;
    paymentFailureRate: number;
    suspiciousUsersRows: Record<string, string>[];
    securityByTypeRows: Array<{
      eventType: string;
      severity: string;
      count: string;
    }>;
    recentAlerts: SecurityLog[];
  }) {
    const countSecurity = (type: SecurityEventType) =>
      params.securityByTypeRows
        .filter((row) => row.eventType === type)
        .reduce((sum, row) => sum + Number(row.count), 0);

    const securityByTypeMap = new Map<
      string,
      { eventType: string; count: number; severity: string }
    >();
    for (const row of params.securityByTypeRows) {
      const existing = securityByTypeMap.get(row.eventType);
      if (existing) {
        existing.count += Number(row.count);
        if (row.severity === 'CRITICAL') {
          existing.severity = 'CRITICAL';
        }
      } else {
        securityByTypeMap.set(row.eventType, {
          eventType: row.eventType,
          count: Number(row.count),
          severity: row.severity,
        });
      }
    }

    return {
      cancelRate: params.cancelRate,
      paymentFailureRate: params.paymentFailureRate,
      failedLoginsCount: countSecurity(SecurityEventType.LOGIN_FAILED),
      duplicateCheckinsCount: countSecurity(
        SecurityEventType.CHECKIN_DUPLICATE,
      ),
      invalidCheckinsCount: countSecurity(SecurityEventType.CHECKIN_INVALID),
      paymentFailedCount: countSecurity(SecurityEventType.PAYMENT_FAILED),
      suspiciousUsers: params.suspiciousUsersRows.map((row) => ({
        userId: Number(row.userId),
        fullName: row.fullName,
        email: row.email,
        totalOrders: Number(row.totalOrders),
        cancelledCount: Number(row.cancelledCount),
      })),
      securityByType: Array.from(securityByTypeMap.values()).sort(
        (a, b) => b.count - a.count,
      ),
      recentAlerts: params.recentAlerts.map((item) => ({
        id: item.id,
        eventType: item.eventType,
        severity: item.severity,
        actorEmail: item.actorEmail,
        targetCode: item.targetCode,
        detail: item.detail,
        createdAt: item.createdAt,
      })),
    };
  }

  getSystemHealth() {
    return this.metricsService.getHealthSummary();
  }

  // API 1: Admin — Tổng quan Kinh doanh, Cross-filtering, Geo-map & An toàn Vận hành
  async getAdminOverview(query: GetAdminDashboardQueryDto) {
    const days = query.days ?? DEFAULT_DASHBOARD_DAYS;
    const { categoryId, city } = query;
    const { startDate, labels } = this.buildDateRange(days);

    const baseOrderQb = this.applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .where('order.createdAt >= :startDate', { startDate }),
      'event',
      categoryId,
      city,
    );

    const baseEventQb = this.applyEventFilters(
      this.eventRepo.createQueryBuilder('event'),
      'event',
      categoryId,
      city,
    );

    const baseTicketQb = this.applyEventFilters(
      this.ticketRepo
        .createQueryBuilder('ticket')
        .innerJoin('ticket.event', 'event')
        .where('ticket.createdAt >= :startDate', { startDate }),
      'event',
      categoryId,
      city,
    );

    // Category breakdown keeps all categories visible while respecting days + city
    const categoryQb = this.applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .innerJoin('event.category', 'category')
        .leftJoin('order.items', 'item')
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .andWhere('order.createdAt >= :startDate', { startDate }),
      'event',
      undefined,
      city,
    );

    // Geo breakdown keeps all cities visible while respecting days + categoryId
    const geoOrdersQb = this.applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .where('order.createdAt >= :startDate', { startDate }),
      'event',
      categoryId,
      undefined,
    );

    const geoTicketsQb = this.applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .leftJoin('order.items', 'item')
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .andWhere('order.createdAt >= :startDate', { startDate }),
      'event',
      categoryId,
      undefined,
    );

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
      geoOrdersRows,
      geoTicketsRows,
      suspiciousUsersRows,
      securityByTypeRows,
      recentAlerts,
      categoriesList,
      citiesRows,
    ] = await Promise.all([
      baseOrderQb
        .clone()
        .select([
          'COUNT(order.id) AS totalOrdersCreated',
          'COALESCE(SUM(order.totalAmount), 0) AS grossRevenue',
          `SUM(CASE WHEN order.status = :paid THEN 1 ELSE 0 END) AS paidOrdersCount`,
          `SUM(CASE WHEN order.status = :cancelled THEN 1 ELSE 0 END) AS cancelledOrdersCount`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.platformFee ELSE 0 END), 0) AS platformFee`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.organizerNetAmount ELSE 0 END), 0) AS organizerNetTotal`,
          `COALESCE(AVG(CASE WHEN order.status = :paid AND order.paidAt IS NOT NULL THEN TIMESTAMPDIFF(SECOND, order.createdAt, order.paidAt) END), 0) AS avgOrderCycleSeconds`,
        ])
        .setParameters({
          paid: OrderStatus.PAID,
          cancelled: OrderStatus.CANCELLED,
        })
        .getRawOne<Record<string, string>>(),

      this.eventRepo.countBy({ status: EventStatus.PENDING_APPROVAL }),

      baseEventQb
        .clone()
        .select('COALESCE(SUM(event.viewCount), 0)', 'totalViews')
        .getRawOne<{ totalViews: string }>(),

      baseTicketQb
        .clone()
        .select([
          'COUNT(ticket.id) AS totalTicketsSold',
          `SUM(CASE WHEN ticket.status = :used THEN 1 ELSE 0 END) AS totalCheckedIn`,
        ])
        .andWhere('ticket.status IN (:...sold)', {
          sold: [TicketStatus.VALID, TicketStatus.USED],
        })
        .setParameter('used', TicketStatus.USED)
        .getRawOne<{ totalTicketsSold: string; totalCheckedIn: string }>(),

      baseOrderQb
        .clone()
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .select('order.userId', 'userId')
        .addSelect('COUNT(order.id)', 'cnt')
        .groupBy('order.userId')
        .getRawMany<{ userId: string; cnt: string }>(),

      baseOrderQb
        .clone()
        .select([
          `DATE_FORMAT(order.createdAt, '%Y-%m-%d') AS date`,
          'COALESCE(SUM(order.totalAmount), 0) AS grossRevenue',
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.platformFee ELSE 0 END), 0) AS platformFee`,
          'COUNT(order.id) AS ordersCount',
          `SUM(CASE WHEN order.status = :paid THEN 1 ELSE 0 END) AS paidOrders`,
          `SUM(CASE WHEN order.status = :cancelled THEN 1 ELSE 0 END) AS cancelledOrders`,
        ])
        .setParameters({
          paid: OrderStatus.PAID,
          cancelled: OrderStatus.CANCELLED,
        })
        .groupBy(`DATE_FORMAT(order.createdAt, '%Y-%m-%d')`)
        .getRawMany<Record<string, string>>(),

      categoryQb
        .select([
          'category.id AS categoryId',
          'category.name AS categoryName',
          'COALESCE(SUM(item.subtotal), 0) AS revenue',
          'COALESCE(SUM(item.quantity), 0) AS ticketsSold',
        ])
        .groupBy('category.id')
        .addGroupBy('category.name')
        .orderBy('revenue', 'DESC')
        .getRawMany<{
          categoryId: string;
          categoryName: string;
          revenue: string;
          ticketsSold: string;
        }>(),

      baseOrderQb
        .clone()
        .innerJoin('event.category', 'category')
        .leftJoin('order.items', 'item')
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .select([
          'event.id AS id',
          'event.title AS title',
          'event.city AS city',
          'category.name AS categoryName',
          'COALESCE(SUM(item.subtotal), 0) AS revenue',
          'COALESCE(SUM(item.quantity), 0) AS ticketsSold',
        ])
        .groupBy('event.id')
        .addGroupBy('event.title')
        .addGroupBy('event.city')
        .addGroupBy('category.name')
        .orderBy('revenue', 'DESC')
        .limit(TOP_EVENTS_LIMIT)
        .getRawMany<{
          id: string;
          title: string;
          city: string;
          categoryName: string;
          revenue: string;
          ticketsSold: string;
        }>(),

      baseOrderQb
        .clone()
        .innerJoin('event.organizer', 'organizer')
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .select([
          'organizer.id AS organizerId',
          `COALESCE(organizer.organizationName, organizer.fullName) AS organizerName`,
          'COUNT(DISTINCT event.id) AS eventsCount',
          'COALESCE(SUM(order.totalAmount), 0) AS grossSales',
          'COALESCE(SUM(order.platformFee), 0) AS platformFee',
          'COALESCE(SUM(order.organizerNetAmount), 0) AS netPayout',
        ])
        .groupBy('organizer.id')
        .addGroupBy('organizer.organizationName')
        .addGroupBy('organizer.fullName')
        .orderBy('grossSales', 'DESC')
        .getRawMany<Record<string, string>>(),

      geoOrdersQb
        .select([
          'event.city AS city',
          'AVG(event.latitude) AS latitude',
          'AVG(event.longitude) AS longitude',
          'COUNT(order.id) AS ordersCount',
          `SUM(CASE WHEN order.status = :paid THEN 1 ELSE 0 END) AS paidOrdersCount`,
          `SUM(CASE WHEN order.status = :cancelled THEN 1 ELSE 0 END) AS cancelledOrdersCount`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS revenue`,
        ])
        .setParameters({
          paid: OrderStatus.PAID,
          cancelled: OrderStatus.CANCELLED,
        })
        .groupBy('event.city')
        .orderBy('revenue', 'DESC')
        .getRawMany<Record<string, string>>(),

      geoTicketsQb
        .select([
          'event.city AS city',
          'COALESCE(SUM(item.quantity), 0) AS ticketsSold',
        ])
        .groupBy('event.city')
        .getRawMany<{ city: string; ticketsSold: string }>(),

      baseOrderQb
        .clone()
        .innerJoin('order.user', 'buyer')
        .select([
          'buyer.id AS userId',
          'buyer.fullName AS fullName',
          'buyer.email AS email',
          'COUNT(order.id) AS totalOrders',
          `SUM(CASE WHEN order.status = :cancelled THEN 1 ELSE 0 END) AS cancelledCount`,
        ])
        .setParameter('cancelled', OrderStatus.CANCELLED)
        .groupBy('buyer.id')
        .addGroupBy('buyer.fullName')
        .addGroupBy('buyer.email')
        .having('cancelledCount >= :minCancels', {
          minCancels: SUSPICIOUS_USERS_MIN_CANCELS,
        })
        .orderBy('cancelledCount', 'DESC')
        .limit(SUSPICIOUS_USERS_LIMIT)
        .getRawMany<Record<string, string>>(),

      this.securityLogRepo
        .createQueryBuilder('log')
        .select([
          'log.eventType AS eventType',
          'log.severity AS severity',
          'COUNT(log.id) AS count',
        ])
        .where('log.createdAt >= :startDate', { startDate })
        .groupBy('log.eventType')
        .addGroupBy('log.severity')
        .orderBy('count', 'DESC')
        .getRawMany<{ eventType: string; severity: string; count: string }>(),

      this.securityLogRepo.find({
        order: { createdAt: 'DESC' },
        take: RECENT_ALERTS_LIMIT,
      }),

      this.categoryRepo.find({
        where: { isActive: true },
        select: { id: true, name: true },
        order: { name: 'ASC' },
      }),

      this.eventRepo
        .createQueryBuilder('event')
        .select('DISTINCT event.city', 'city')
        .where("event.city IS NOT NULL AND event.city != ''")
        .orderBy('event.city', 'ASC')
        .getRawMany<{ city: string }>(),
    ]);

    const grossRevenue = Number(ordersAggRaw?.grossRevenue ?? 0);
    const netRevenue = Number(ordersAggRaw?.netRevenue ?? 0);
    const platformFee = Number(ordersAggRaw?.platformFee ?? 0);
    const organizerNetTotal = Number(ordersAggRaw?.organizerNetTotal ?? 0);
    const totalOrdersCreated = Number(ordersAggRaw?.totalOrdersCreated ?? 0);
    const paidOrdersCount = Number(ordersAggRaw?.paidOrdersCount ?? 0);
    const cancelledOrdersCount = Number(
      ordersAggRaw?.cancelledOrdersCount ?? 0,
    );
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
    const cancelRate = this.toPercent(cancelledOrdersCount, totalOrdersCreated);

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

    const orderHealthChart = labels.map((date) => {
      const row = revenueMap.get(date);
      const paid = Number(row?.paidOrders ?? 0);
      const cancelled = Number(row?.cancelledOrders ?? 0);
      const total = paid + cancelled;
      return {
        date,
        paidOrders: paid,
        cancelledOrders: cancelled,
        cancelRate: this.toPercent(cancelled, total),
      };
    });

    const geoBreakdown = this.buildGeoBreakdown(geoOrdersRows, geoTicketsRows);
    const safety = this.buildSafetySummary({
      cancelRate,
      paymentFailureRate:
        totalOrdersCreated > 0
          ? Number((100 - paymentSuccessRate).toFixed(2))
          : 0,
      suspiciousUsersRows,
      securityByTypeRows,
      recentAlerts,
    });

    return {
      days,
      appliedFilters: {
        categoryId: categoryId ?? null,
        city: city ?? null,
      },
      filterOptions: {
        categories: categoriesList.map((c) => ({ id: c.id, name: c.name })),
        cities: citiesRows.map((c) => c.city),
      },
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
        totalCheckedIn,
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
      orderHealthChart,
      categoryBreakdown: categoryRows.map((row) => ({
        categoryId: Number(row.categoryId),
        categoryName: row.categoryName,
        revenue: Number(row.revenue),
        ticketsSold: Number(row.ticketsSold),
      })),
      geoBreakdown,
      topEvents: topEventsRows.map((row) => ({
        id: Number(row.id),
        title: row.title,
        city: row.city,
        categoryName: row.categoryName,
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
      safety,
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

    const eventQb = this.eventRepo
      .createQueryBuilder('event')
      .where('event.organizerId = :organizerId', { organizerId });

    const ticketQb = this.ticketRepo
      .createQueryBuilder('ticket')
      .innerJoin('ticket.event', 'event')
      .where('event.organizerId = :organizerId', { organizerId })
      .andWhere('ticket.status IN (:...sold)', {
        sold: [TicketStatus.VALID, TicketStatus.USED],
      });

    const tierQb = this.ticketTierRepo
      .createQueryBuilder('tier')
      .innerJoin('tier.event', 'event')
      .where('event.organizerId = :organizerId', { organizerId });

    if (query.eventId !== undefined) {
      orderQb.andWhere('order.eventId = :eventId', { eventId: query.eventId });
      eventQb.andWhere('event.id = :eventId', { eventId: query.eventId });
      ticketQb.andWhere('ticket.eventId = :eventId', {
        eventId: query.eventId,
      });
      tierQb.andWhere('tier.eventId = :eventId', { eventId: query.eventId });
    }

    const [
      ordersAggRaw,
      viewsRaw,
      ticketsAggRaw,
      revenueRows,
      tierRows,
      tierRevenueRows,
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

      ticketQb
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

      tierQb
        .select([
          'tier.name AS tierName',
          'COALESCE(SUM(tier.soldQuantity), 0) AS soldQuantity',
          'COALESCE(SUM(tier.totalQuantity), 0) AS totalQuantity',
          'COALESCE(SUM(tier.soldQuantity * tier.price), 0) AS estimatedRevenue',
        ])
        .groupBy('tier.name')
        .orderBy('soldQuantity', 'DESC')
        .getRawMany<Record<string, string>>(),

      orderQb
        .clone()
        .innerJoin('order.items', 'item')
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .select([
          'item.tierName AS tierName',
          'COALESCE(SUM(item.subtotal), 0) AS actualRevenue',
        ])
        .groupBy('item.tierName')
        .getRawMany<{ tierName: string; actualRevenue: string }>(),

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
    const actualTierRevMap = new Map(
      tierRevenueRows.map((r) => [r.tierName, Number(r.actualRevenue ?? 0)]),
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
      tierBreakdown: tierRows.map((row) => {
        const sold = Number(row.soldQuantity);
        const total = Number(row.totalQuantity);
        return {
          tierName: row.tierName,
          soldQuantity: sold,
          totalQuantity: total,
          occupancyRate: this.toPercent(sold, total),
          revenue:
            actualTierRevMap.get(row.tierName) ?? Number(row.estimatedRevenue),
        };
      }),
      eventsList: organizerEvents.map((ev) => ({
        id: ev.id,
        title: ev.title,
        status: ev.status,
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
