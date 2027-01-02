import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TrafficVisit } from '../../analytics/entities/traffic-visit.entity.js';
import { BannerBooking } from '../../banners/entities/banner-booking.entity.js';
import { Event } from '../../events/entities/event.entity.js';
import { Order } from '../../orders/entities/order.entity.js';
import { OrderStatus } from '../../orders/enums/order-status.enum.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../../tickets/enums/ticket-status.enum.js';
import { DEFAULT_DASHBOARD_DAYS } from '../dashboard.constants.js';
import { GetOrganizerDashboardQueryDto } from '../dto/get-dashboard-query.dto.js';
import {
  roundToDecimals,
  toPercent,
} from '../../common/utils/number.util.js';
import {
  buildTrafficSourceBreakdown,
  calcChangePercent,
  resolveDashboardDateRange,
} from '../utils/dashboard-query.util.js';

@Injectable()
export class OrganizerDashboardService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
    @InjectRepository(TrafficVisit)
    private readonly trafficVisitRepo: Repository<TrafficVisit>,
    @InjectRepository(BannerBooking)
    private readonly bannerBookingRepo: Repository<BannerBooking>,
  ) {}

  async getOverview(organizerId: number, query: GetOrganizerDashboardQueryDto) {
    const days = query.days ?? DEFAULT_DASHBOARD_DAYS;
    const range = resolveDashboardDateRange({
      from: query.from,
      to: query.to,
      days,
    });
    const {
      startDate,
      endDate,
      prevStartDate,
      prevEndDate,
      labels,
      bucketUnit,
    } = range;
    const dateFormatExpr =
      bucketUnit === 'month'
        ? `DATE_FORMAT(order.createdAt, '%Y-%m')`
        : `DATE_FORMAT(order.createdAt, '%Y-%m-%d')`;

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

    const trafficQb = this.trafficVisitRepo
      .createQueryBuilder('visit')
      .innerJoin('visit.event', 'event')
      .where('event.organizerId = :organizerId', { organizerId })
      .andWhere(
        'visit.createdAt >= :startDate AND visit.createdAt <= :endDate',
        { startDate, endDate },
      );

    if (query.eventId !== undefined) {
      orderQb.andWhere('order.eventId = :eventId', { eventId: query.eventId });
      eventQb.andWhere('event.id = :eventId', { eventId: query.eventId });
      ticketQb.andWhere('ticket.eventId = :eventId', {
        eventId: query.eventId,
      });
      tierQb.andWhere('tier.eventId = :eventId', { eventId: query.eventId });
      trafficQb.andWhere('visit.eventId = :eventId', {
        eventId: query.eventId,
      });
    }

    const [
      ordersAggRaw,
      prevOrdersAggRaw,
      viewsRaw,
      ticketsAggRaw,
      revenueRows,
      tierRows,
      tierRevenueRows,
      organizerEvents,
      trafficSourceRows,
    ] = await Promise.all([
      orderQb
        .clone()
        .andWhere(
          'order.createdAt >= :startDate AND order.createdAt <= :endDate',
          { startDate, endDate },
        )
        .select([
          'COUNT(order.id) AS totalOrdersCreated',
          `SUM(CASE WHEN order.status = :paid THEN 1 ELSE 0 END) AS paidOrdersCount`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.platformFee ELSE 0 END), 0) AS platformFee`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.organizerNetAmount ELSE 0 END), 0) AS netPayout`,
        ])
        .setParameter('paid', OrderStatus.PAID)
        .getRawOne<Record<string, string>>(),

      orderQb
        .clone()
        .andWhere(
          'order.createdAt >= :prevStartDate AND order.createdAt <= :prevEndDate',
          { prevStartDate, prevEndDate },
        )
        .select([
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS netRevenue`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.organizerNetAmount ELSE 0 END), 0) AS netPayout`,
        ])
        .setParameter('paid', OrderStatus.PAID)
        .getRawOne<{ netRevenue: string; netPayout: string }>(),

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
        .andWhere(
          'order.createdAt >= :startDate AND order.createdAt <= :endDate',
          { startDate, endDate },
        )
        .select([
          `${dateFormatExpr} AS date`,
          'COALESCE(SUM(item.subtotal), 0) AS revenue',
          'COALESCE(SUM(item.quantity), 0) AS ticketsSold',
        ])
        .groupBy(dateFormatExpr)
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

      trafficQb
        .select('visit.source', 'source')
        .addSelect('COUNT(visit.id)', 'visits')
        .groupBy('visit.source')
        .orderBy('visits', 'DESC')
        .getRawMany<{ source: string; visits: string }>(),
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

    const bannerDateFormatExpr =
      bucketUnit === 'month'
        ? `DATE_FORMAT(banner.paidAt, '%Y-%m')`
        : `DATE_FORMAT(banner.paidAt, '%Y-%m-%d')`;

    const bannerQb = this.bannerBookingRepo
      .createQueryBuilder('banner')
      .where('banner.organizerId = :organizerId', { organizerId })
      .andWhere('banner.paidAt IS NOT NULL');

    if (query.eventId !== undefined) {
      bannerQb.andWhere('banner.eventId = :eventId', { eventId: query.eventId });
    }

    const [bannerAggRaw, prevBannerAggRaw, bannerExpenseRows] =
      await Promise.all([
        bannerQb
          .clone()
          .andWhere(
            'banner.paidAt >= :startDate AND banner.paidAt <= :endDate',
            { startDate, endDate },
          )
          .select('COALESCE(SUM(banner.amount), 0)', 'bannerExpense')
          .getRawOne<{ bannerExpense: string }>(),

        bannerQb
          .clone()
          .andWhere(
            'banner.paidAt >= :prevStartDate AND banner.paidAt <= :prevEndDate',
            { prevStartDate, prevEndDate },
          )
          .select('COALESCE(SUM(banner.amount), 0)', 'bannerExpense')
          .getRawOne<{ bannerExpense: string }>(),

        bannerQb
          .clone()
          .andWhere(
            'banner.paidAt >= :startDate AND banner.paidAt <= :endDate',
            { startDate, endDate },
          )
          .select([
            `${bannerDateFormatExpr} AS date`,
            'COALESCE(SUM(banner.amount), 0) AS bannerExpense',
          ])
          .groupBy(bannerDateFormatExpr)
          .getRawMany<{ date: string; bannerExpense: string }>(),
      ]);

    const bannerExpense = Number(bannerAggRaw?.bannerExpense ?? 0);
    const prevBannerExpense = Number(prevBannerAggRaw?.bannerExpense ?? 0);
    const bannerExpenseMap = new Map(
      bannerExpenseRows.map((row) => [row.date, Number(row.bannerExpense ?? 0)]),
    );

    const netRevenue = Number(ordersAggRaw?.netRevenue ?? 0);
    const platformFee = Number(ordersAggRaw?.platformFee ?? 0);
    const netPayout = Number(ordersAggRaw?.netPayout ?? 0);
    const netProfit = netPayout - bannerExpense;
    const totalOrdersCreated = Number(ordersAggRaw?.totalOrdersCreated ?? 0);
    const paidOrdersCount = Number(ordersAggRaw?.paidOrdersCount ?? 0);
    const totalViews = Number(viewsRaw?.totalViews ?? 0);
    const totalTicketsSold = Number(ticketsAggRaw?.totalTicketsSold ?? 0);
    const totalCheckedIn = Number(ticketsAggRaw?.totalCheckedIn ?? 0);
    const paymentSuccessRate = toPercent(paidOrdersCount, totalOrdersCreated);

    const revenueMap = new Map(revenueRows.map((row) => [row.date, row]));
    const revenueChart = labels.map((date) => {
      const row = revenueMap.get(date);
      return {
        date,
        revenue: Number(row?.revenue ?? 0),
        bannerExpense: bannerExpenseMap.get(date) ?? 0,
        ticketsSold: Number(row?.ticketsSold ?? 0),
      };
    });

    const prevNetRevenue = Number(prevOrdersAggRaw?.netRevenue ?? 0);
    const prevNetPayout = Number(prevOrdersAggRaw?.netPayout ?? 0);
    const prevNetProfit = prevNetPayout - prevBannerExpense;

    return {
      days: range.spanDays,
      dateRange: {
        from: range.from,
        to: range.to,
        prevFrom: range.prevFrom,
        prevTo: range.prevTo,
        bucketUnit: range.bucketUnit,
      },
      kpis: {
        netRevenue,
        platformFee,
        netPayout,
        bannerExpense,
        netProfit,
        aov:
          paidOrdersCount > 0
            ? roundToDecimals(netRevenue / paidOrdersCount)
            : 0,
        totalTicketsSold,
        totalCheckedIn,
        checkInRate: toPercent(totalCheckedIn, totalTicketsSold),
      },
      comparison: {
        prevNetRevenue,
        netRevenueChangePercent: calcChangePercent(netRevenue, prevNetRevenue),
        prevNetPayout,
        netPayoutChangePercent: calcChangePercent(netPayout, prevNetPayout),
        prevBannerExpense,
        bannerExpenseChangePercent: calcChangePercent(
          bannerExpense,
          prevBannerExpense,
        ),
        prevNetProfit,
        netProfitChangePercent: calcChangePercent(netProfit, prevNetProfit),
      },
      funnel: {
        totalViews,
        totalOrdersCreated,
        paidOrdersCount,
        conversionRate: toPercent(paidOrdersCount, totalViews),
        abandonmentRate:
          totalOrdersCreated > 0
            ? roundToDecimals(100 - paymentSuccessRate)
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
          occupancyRate: toPercent(sold, total),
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
      trafficSources: buildTrafficSourceBreakdown(trafficSourceRows),
    };
  }
}
