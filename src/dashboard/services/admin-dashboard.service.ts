import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TrafficVisit } from '../../analytics/entities/traffic-visit.entity.js';
import { BannerBooking } from '../../banners/entities/banner-booking.entity.js';
import { Category } from '../../categories/entities/category.entity.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { Order } from '../../orders/entities/order.entity.js';
import { OrderStatus } from '../../orders/enums/order-status.enum.js';
import { Ticket } from '../../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../../tickets/enums/ticket-status.enum.js';
import {
  DEFAULT_DASHBOARD_DAYS,
  DEFAULT_VIETNAM_CENTER_COORDS,
  FALLBACK_CITY_COORDS,
  RECENT_ALERTS_LIMIT,
  SUSPICIOUS_USERS_LIMIT,
  SUSPICIOUS_USERS_MIN_CANCELS,
  TOP_EVENTS_LIMIT,
} from '../dashboard.constants.js';
import { GetAdminDashboardQueryDto } from '../dto/get-dashboard-query.dto.js';
import { SecurityLog } from '../../security-logs/entities/security-log.entity.js';
import { SecurityEventType } from '../../security-logs/enums/security-event-type.enum.js';
import {
  roundToDecimals,
  toPercent,
} from '../../common/utils/number.util.js';
import {
  applyEventFilters,
  buildTrafficSourceBreakdown,
  calcChangePercent,
  resolveDashboardDateRange,
} from '../utils/dashboard-query.util.js';

@Injectable()
export class AdminDashboardService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(SecurityLog)
    private readonly securityLogRepo: Repository<SecurityLog>,
    @InjectRepository(TrafficVisit)
    private readonly trafficVisitRepo: Repository<TrafficVisit>,
    @InjectRepository(BannerBooking)
    private readonly bannerBookingRepo: Repository<BannerBooking>,
  ) {}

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

  async getOverview(query: GetAdminDashboardQueryDto) {
    const days = query.days ?? DEFAULT_DASHBOARD_DAYS;
    const { categoryId, city, from: queryFrom, to: queryTo } = query;
    const range = resolveDashboardDateRange({
      from: queryFrom,
      to: queryTo,
      days,
    });
    const { startDate, endDate, prevStartDate, prevEndDate, labels, bucketUnit } =
      range;
    const dateFormatExpr =
      bucketUnit === 'month'
        ? `DATE_FORMAT(order.createdAt, '%Y-%m')`
        : `DATE_FORMAT(order.createdAt, '%Y-%m-%d')`;

    const baseOrderQb = applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .where('order.createdAt >= :startDate AND order.createdAt <= :endDate', {
          startDate,
          endDate,
        }),
      'event',
      categoryId,
      city,
    );

    const prevOrderQb = applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .where(
          'order.createdAt >= :prevStartDate AND order.createdAt <= :prevEndDate',
          {
            prevStartDate,
            prevEndDate,
          },
        ),
      'event',
      categoryId,
      city,
    );

    const baseEventQb = applyEventFilters(
      this.eventRepo.createQueryBuilder('event'),
      'event',
      categoryId,
      city,
    );

    const baseTicketQb = applyEventFilters(
      this.ticketRepo
        .createQueryBuilder('ticket')
        .innerJoin('ticket.event', 'event')
        .where(
          'ticket.createdAt >= :startDate AND ticket.createdAt <= :endDate',
          { startDate, endDate },
        ),
      'event',
      categoryId,
      city,
    );

    const categoryQb = applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .innerJoin('event.category', 'category')
        .leftJoin('order.items', 'item')
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .andWhere(
          'order.createdAt >= :startDate AND order.createdAt <= :endDate',
          { startDate, endDate },
        ),
      'event',
      undefined,
      city,
    );

    const geoOrdersQb = applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .where('order.createdAt >= :startDate AND order.createdAt <= :endDate', {
          startDate,
          endDate,
        }),
      'event',
      categoryId,
      undefined,
    );

    const geoTicketsQb = applyEventFilters(
      this.orderRepo
        .createQueryBuilder('order')
        .innerJoin('order.event', 'event')
        .leftJoin('order.items', 'item')
        .where('order.status = :paid', { paid: OrderStatus.PAID })
        .andWhere(
          'order.createdAt >= :startDate AND order.createdAt <= :endDate',
          { startDate, endDate },
        ),
      'event',
      categoryId,
      undefined,
    );

    const trafficQb = this.trafficVisitRepo
      .createQueryBuilder('visit')
      .where('visit.createdAt >= :startDate AND visit.createdAt <= :endDate', {
        startDate,
        endDate,
      });

    if (categoryId !== undefined || city) {
      trafficQb.innerJoin('visit.event', 'event');
      applyEventFilters(trafficQb, 'event', categoryId, city);
    }

    const [
      ordersAggRaw,
      prevOrdersAggRaw,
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
      trafficSourceRows,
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

      prevOrderQb
        .clone()
        .select([
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.platformFee ELSE 0 END), 0) AS platformFee`,
        ])
        .setParameter('paid', OrderStatus.PAID)
        .getRawOne<{ netRevenue: string; platformFee: string }>(),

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
          `${dateFormatExpr} AS date`,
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
        .groupBy(dateFormatExpr)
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
        .where('log.createdAt >= :startDate AND log.createdAt <= :endDate', {
          startDate,
          endDate,
        })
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
        select: { id: true, name: true, slug: true },
        order: { name: 'ASC' },
      }),

      this.eventRepo
        .createQueryBuilder('event')
        .select('DISTINCT event.city', 'city')
        .where("event.city IS NOT NULL AND event.city != ''")
        .orderBy('event.city', 'ASC')
        .getRawMany<{ city: string }>(),

      trafficQb
        .select('visit.source', 'source')
        .addSelect('COUNT(visit.id)', 'visits')
        .groupBy('visit.source')
        .orderBy('visits', 'DESC')
        .getRawMany<{ source: string; visits: string }>(),
    ]);

    const bannerDateFormatExpr =
      bucketUnit === 'month'
        ? `DATE_FORMAT(banner.paidAt, '%Y-%m')`
        : `DATE_FORMAT(banner.paidAt, '%Y-%m-%d')`;

    const bannerQb = this.bannerBookingRepo
      .createQueryBuilder('banner')
      .innerJoin('banner.event', 'event')
      .where('banner.paidAt IS NOT NULL');
    applyEventFilters(bannerQb, 'event', categoryId, city);

    const [bannerAggRaw, prevBannerAggRaw, bannerRevenueRows] =
      await Promise.all([
        bannerQb
          .clone()
          .andWhere(
            'banner.paidAt >= :startDate AND banner.paidAt <= :endDate',
            { startDate, endDate },
          )
          .select('COALESCE(SUM(banner.amount), 0)', 'bannerRevenue')
          .getRawOne<{ bannerRevenue: string }>(),

        bannerQb
          .clone()
          .andWhere(
            'banner.paidAt >= :prevStartDate AND banner.paidAt <= :prevEndDate',
            { prevStartDate, prevEndDate },
          )
          .select('COALESCE(SUM(banner.amount), 0)', 'bannerRevenue')
          .getRawOne<{ bannerRevenue: string }>(),

        bannerQb
          .clone()
          .andWhere(
            'banner.paidAt >= :startDate AND banner.paidAt <= :endDate',
            { startDate, endDate },
          )
          .select([
            `${bannerDateFormatExpr} AS date`,
            'COALESCE(SUM(banner.amount), 0) AS bannerRevenue',
          ])
          .groupBy(bannerDateFormatExpr)
          .getRawMany<{ date: string; bannerRevenue: string }>(),
      ]);

    const bannerRevenue = Number(bannerAggRaw?.bannerRevenue ?? 0);
    const prevBannerRevenue = Number(prevBannerAggRaw?.bannerRevenue ?? 0);
    const bannerRevenueMap = new Map(
      bannerRevenueRows.map((row) => [row.date, Number(row.bannerRevenue ?? 0)]),
    );

    const grossRevenue = Number(ordersAggRaw?.grossRevenue ?? 0);
    const netRevenue = Number(ordersAggRaw?.netRevenue ?? 0);
    const platformFee = Number(ordersAggRaw?.platformFee ?? 0);
    const totalProfit = platformFee + bannerRevenue;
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
    const paymentSuccessRate = toPercent(paidOrdersCount, totalOrdersCreated);
    const cancelRate = toPercent(cancelledOrdersCount, totalOrdersCreated);

    const revenueMap = new Map(revenueRows.map((row) => [row.date, row]));
    const revenueChart = labels.map((date) => {
      const row = revenueMap.get(date);
      return {
        date,
        grossRevenue: Number(row?.grossRevenue ?? 0),
        netRevenue: Number(row?.netRevenue ?? 0),
        platformFee: Number(row?.platformFee ?? 0),
        bannerRevenue: bannerRevenueMap.get(date) ?? 0,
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
        cancelRate: toPercent(cancelled, total),
      };
    });

    const geoBreakdown = this.buildGeoBreakdown(geoOrdersRows, geoTicketsRows);
    const safety = this.buildSafetySummary({
      cancelRate,
      paymentFailureRate:
        totalOrdersCreated > 0
          ? roundToDecimals(100 - paymentSuccessRate)
          : 0,
      suspiciousUsersRows,
      securityByTypeRows,
      recentAlerts,
    });

    const prevNetRevenue = Number(prevOrdersAggRaw?.netRevenue ?? 0);
    const prevPlatformFee = Number(prevOrdersAggRaw?.platformFee ?? 0);
    const prevTotalProfit = prevPlatformFee + prevBannerRevenue;

    return {
      days: range.spanDays,
      dateRange: {
        from: range.from,
        to: range.to,
        prevFrom: range.prevFrom,
        prevTo: range.prevTo,
        bucketUnit: range.bucketUnit,
      },
      appliedFilters: {
        categoryId: categoryId ?? null,
        city: city ?? null,
      },
      filterOptions: {
        categories: categoriesList.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
        })),
        cities: citiesRows.map((c) => c.city),
      },
      kpis: {
        grossRevenue,
        netRevenue,
        platformFee,
        bannerRevenue,
        totalProfit,
        organizerNetTotal,
        aov:
          paidOrdersCount > 0
            ? roundToDecimals(netRevenue / paidOrdersCount)
            : 0,
        pendingEventsCount,
        totalTicketsSold,
        totalCheckedIn,
      },
      comparison: {
        prevNetRevenue,
        netRevenueChangePercent: calcChangePercent(netRevenue, prevNetRevenue),
        prevPlatformFee,
        platformFeeChangePercent: calcChangePercent(
          platformFee,
          prevPlatformFee,
        ),
        prevBannerRevenue,
        bannerRevenueChangePercent: calcChangePercent(
          bannerRevenue,
          prevBannerRevenue,
        ),
        prevTotalProfit,
        totalProfitChangePercent: calcChangePercent(
          totalProfit,
          prevTotalProfit,
        ),
      },
      funnel: {
        totalViews,
        totalOrdersCreated,
        paidOrdersCount,
        totalCheckedIn,
        conversionRate: toPercent(paidOrdersCount, totalViews),
        abandonmentRate:
          totalOrdersCreated > 0
            ? roundToDecimals(100 - paymentSuccessRate)
            : 0,
        paymentSuccessRate,
        repeatPurchaseRate: toPercent(repeatBuyers, totalBuyers),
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
      trafficSources: buildTrafficSourceBreakdown(trafficSourceRows),
      safety,
    };
  }
}
