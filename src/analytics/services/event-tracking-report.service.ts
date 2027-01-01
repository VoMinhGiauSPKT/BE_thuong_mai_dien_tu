import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MS_PER_DAY } from '../../common/constants/platform.constants.js';
import { toPercent } from '../../common/utils/number.util.js';
import { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import { Order } from '../../orders/entities/order.entity.js';
import { OrderStatus } from '../../orders/enums/order-status.enum.js';
import { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import { Ticket } from '../../tickets/entities/ticket.entity.js';
import { TicketStatus } from '../../tickets/enums/ticket-status.enum.js';
import { GetEventTrackingQueryDto } from '../dto/get-event-tracking-query.dto.js';
import { TrackingEvent } from '../entities/tracking-event.entity.js';
import { TrafficVisit } from '../entities/traffic-visit.entity.js';
import { TrackingEventName } from '../enums/tracking-event-name.enum.js';

@Injectable()
export class EventTrackingReportService {
  constructor(
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
    @InjectRepository(TrafficVisit)
    private readonly trafficVisitRepo: Repository<TrafficVisit>,
    @InjectRepository(TrackingEvent)
    private readonly trackingEventRepo: Repository<TrackingEvent>,
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(Ticket)
    private readonly ticketRepo: Repository<Ticket>,
    @InjectRepository(TicketTier)
    private readonly ticketTierRepo: Repository<TicketTier>,
  ) {}

  async getAdminEventTracking(
    eventId: number,
    query: GetEventTrackingQueryDto,
  ) {
    const event = await this.eventRepo.findOne({
      where: { id: eventId },
      select: {
        id: true,
        title: true,
        slug: true,
        status: true,
        viewCount: true,
      },
    });
    if (!event) {
      throw new NotFoundException('Không tìm thấy sự kiện');
    }

    if (
      event.status !== EventStatus.PUBLISHED &&
      event.status !== EventStatus.COMPLETED
    ) {
      throw new BadRequestException(
        'Chỉ hiển thị Event Tracking cho sự kiện đang đăng hoặc đã diễn ra',
      );
    }

    const startDate =
      query.days !== undefined
        ? (() => {
            const d = new Date();
            d.setHours(0, 0, 0, 0);
            return new Date(d.getTime() - (query.days - 1) * MS_PER_DAY);
          })()
        : null;

    const visitQb = this.trafficVisitRepo
      .createQueryBuilder('visit')
      .where('visit.eventId = :eventId', { eventId });
    const trackingQb = this.trackingEventRepo
      .createQueryBuilder('te')
      .where('te.eventId = :eventId', { eventId });
    const orderQb = this.orderRepo
      .createQueryBuilder('order')
      .where('order.eventId = :eventId', { eventId });
    const ticketQb = this.ticketRepo
      .createQueryBuilder('ticket')
      .where('ticket.eventId = :eventId', { eventId })
      .andWhere('ticket.status IN (:...sold)', {
        sold: [TicketStatus.VALID, TicketStatus.USED],
      });

    if (startDate) {
      visitQb.andWhere('visit.createdAt >= :startDate', { startDate });
      trackingQb.andWhere('te.createdAt >= :startDate', { startDate });
      orderQb.andWhere('order.createdAt >= :startDate', { startDate });
      ticketQb.andWhere('ticket.createdAt >= :startDate', { startDate });
    }

    const [
      visitSourceRows,
      orderSourceRows,
      orderAggRaw,
      ticketAggRaw,
      eventNameRows,
      clickElementRows,
      tierCartRows,
      tiers,
    ] = await Promise.all([
      visitQb
        .clone()
        .select('visit.source', 'source')
        .addSelect('COUNT(visit.id)', 'visits')
        .groupBy('visit.source')
        .getRawMany<{ source: string; visits: string }>(),

      orderQb
        .clone()
        .andWhere('order.status = :paid', { paid: OrderStatus.PAID })
        .select('order.trafficSource', 'source')
        .addSelect('COUNT(order.id)', 'ordersCount')
        .addSelect('COALESCE(SUM(order.totalAmount), 0)', 'revenue')
        .groupBy('order.trafficSource')
        .getRawMany<{ source: string; ordersCount: string; revenue: string }>(),

      orderQb
        .clone()
        .select([
          'COUNT(order.id) AS totalOrdersCreated',
          `SUM(CASE WHEN order.status = :paid THEN 1 ELSE 0 END) AS paidOrdersCount`,
          `COALESCE(SUM(CASE WHEN order.status = :paid THEN order.totalAmount ELSE 0 END), 0) AS paidRevenue`,
        ])
        .setParameter('paid', OrderStatus.PAID)
        .getRawOne<{
          totalOrdersCreated: string;
          paidOrdersCount: string;
          paidRevenue: string;
        }>(),

      ticketQb
        .clone()
        .select([
          'COUNT(ticket.id) AS totalTicketsSold',
          `SUM(CASE WHEN ticket.status = :used THEN 1 ELSE 0 END) AS totalCheckedIn`,
        ])
        .setParameter('used', TicketStatus.USED)
        .getRawOne<{ totalTicketsSold: string; totalCheckedIn: string }>(),

      trackingQb
        .clone()
        .select('te.eventName', 'eventName')
        .addSelect('COUNT(te.id)', 'count')
        .groupBy('te.eventName')
        .getRawMany<{ eventName: string; count: string }>(),

      trackingQb
        .clone()
        .andWhere('te.eventName = :clickName', {
          clickName: TrackingEventName.CLICK_CTA,
        })
        .andWhere("te.elementKey IS NOT NULL AND te.elementKey != ''")
        .select('te.elementKey', 'elementKey')
        .addSelect('COUNT(te.id)', 'count')
        .groupBy('te.elementKey')
        .orderBy('count', 'DESC')
        .getRawMany<{ elementKey: string; count: string }>(),

      trackingQb
        .clone()
        .andWhere('te.eventName = :cartName', {
          cartName: TrackingEventName.ADD_TO_CART,
        })
        .andWhere('te.ticketTierId IS NOT NULL')
        .select('te.ticketTierId', 'ticketTierId')
        .addSelect('COUNT(te.id)', 'count')
        .groupBy('te.ticketTierId')
        .getRawMany<{ ticketTierId: string; count: string }>(),

      this.ticketTierRepo.find({
        where: { eventId },
        select: {
          id: true,
          name: true,
          totalQuantity: true,
          soldQuantity: true,
        },
        order: { id: 'ASC' },
      }),
    ]);

    const sourceMap = new Map<
      string,
      { visits: number; ordersCount: number; revenue: number }
    >();
    for (const row of visitSourceRows) {
      const visits = Number(row.visits ?? 0);
      if (visits <= 0) continue;
      const prev = sourceMap.get(row.source) ?? {
        visits: 0,
        ordersCount: 0,
        revenue: 0,
      };
      prev.visits += visits;
      sourceMap.set(row.source, prev);
    }
    for (const row of orderSourceRows) {
      const ordersCount = Number(row.ordersCount ?? 0);
      const revenue = Number(row.revenue ?? 0);
      if (ordersCount <= 0 && revenue <= 0) continue;
      const prev = sourceMap.get(row.source) ?? {
        visits: 0,
        ordersCount: 0,
        revenue: 0,
      };
      prev.ordersCount += ordersCount;
      prev.revenue += revenue;
      sourceMap.set(row.source, prev);
    }

    const sourceEntries = Array.from(sourceMap.entries())
      .map(([source, stats]) => ({ source, ...stats }))
      .sort((a, b) => b.visits - a.visits || b.ordersCount - a.ordersCount);
    const totalVisits = sourceEntries.reduce((s, r) => s + r.visits, 0);
    const totalSourceRevenue = sourceEntries.reduce((s, r) => s + r.revenue, 0);

    const trafficSources = sourceEntries.map((item) => ({
      source: item.source,
      visits: item.visits,
      sharePercent: toPercent(item.visits, totalVisits),
      ordersCount: item.ordersCount,
      revenue: item.revenue,
      revenueSharePercent: toPercent(item.revenue, totalSourceRevenue),
      conversionRate: toPercent(item.ordersCount, item.visits),
    }));

    const eventCountMap = new Map<string, number>();
    for (const row of eventNameRows) {
      eventCountMap.set(row.eventName, Number(row.count ?? 0));
    }

    const viewEvents = eventCountMap.get(TrackingEventName.VIEW_EVENT) ?? 0;
    const clickCtaEvents = eventCountMap.get(TrackingEventName.CLICK_CTA) ?? 0;
    const addToCartEvents =
      eventCountMap.get(TrackingEventName.ADD_TO_CART) ?? 0;
    const applyVoucherEvents =
      eventCountMap.get(TrackingEventName.APPLY_VOUCHER) ?? 0;
    const beginCheckoutEvents =
      eventCountMap.get(TrackingEventName.BEGIN_CHECKOUT) ?? 0;
    const purchaseEvents = eventCountMap.get(TrackingEventName.PURCHASE) ?? 0;

    const totalOrdersCreated = Number(orderAggRaw?.totalOrdersCreated ?? 0);
    const paidOrdersCount = Number(orderAggRaw?.paidOrdersCount ?? 0);
    const paidRevenue = Number(orderAggRaw?.paidRevenue ?? 0);
    const totalTicketsSold = Number(ticketAggRaw?.totalTicketsSold ?? 0);
    const totalCheckedIn = Number(ticketAggRaw?.totalCheckedIn ?? 0);

    const effectiveTotalViews =
      viewEvents > 0 ? viewEvents : Number(event.viewCount ?? 0);
    const viewSource: 'tracking' | 'cumulative' =
      viewEvents > 0 ? 'tracking' : 'cumulative';

    const cartByTierMap = new Map(
      tierCartRows.map((row) => [
        Number(row.ticketTierId),
        Number(row.count ?? 0),
      ]),
    );

    return {
      event: {
        id: event.id,
        title: event.title,
        slug: event.slug,
        status: event.status,
        viewCount: Number(event.viewCount ?? 0),
      },
      days: query.days ?? null,
      summary: {
        clickCtaEvents,
        viewEvents,
        addToCartEvents,
        applyVoucherEvents,
        beginCheckoutEvents,
        purchaseEvents,
        visitsCount: totalVisits,
        totalOrdersCreated,
        paidOrdersCount,
        paidRevenue,
        totalTicketsSold,
        totalCheckedIn,
      },
      funnel: {
        totalViews: effectiveTotalViews,
        viewSource,
        clickCtaCount: clickCtaEvents,
        addToCartCount: addToCartEvents,
        beginCheckoutCount: beginCheckoutEvents,
        totalOrdersCreated,
        paidOrdersCount,
        totalCheckedIn,
      },
      trafficSources,
      clickBreakdown: clickElementRows.map((row) => ({
        elementKey: row.elementKey,
        count: Number(row.count ?? 0),
      })),
      tierInterest: tiers.map((tier) => ({
        ticketTierId: tier.id,
        tierName: tier.name,
        addToCartCount: cartByTierMap.get(tier.id) ?? 0,
        soldQuantity: tier.soldQuantity,
        totalQuantity: tier.totalQuantity,
      })),
    };
  }
}
