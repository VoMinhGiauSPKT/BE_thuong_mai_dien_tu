import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import type { Event } from '../../events/entities/event.entity.js';
import { EventStatus } from '../../events/enums/event-status.enum.js';
import type { Order } from '../../orders/entities/order.entity.js';
import type { TicketTier } from '../../tickets/entities/ticket-tier.entity.js';
import type { Ticket } from '../../tickets/entities/ticket.entity.js';
import type { TrackingEvent } from '../entities/tracking-event.entity.js';
import type { TrafficVisit } from '../entities/traffic-visit.entity.js';
import { EventTrackingReportService } from './event-tracking-report.service.js';

function createQbMock(manyRows: unknown[] = [], oneRow: unknown = null) {
  const qb = {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    setParameter: vi.fn().mockReturnThis(),
    clone: vi.fn(),
    getRawMany: vi.fn().mockResolvedValue(manyRows),
    getRawOne: vi.fn().mockResolvedValue(oneRow),
  };
  qb.clone.mockReturnValue(qb);
  return qb;
}

describe('EventTrackingReportService', () => {
  it('throws 404 when event does not exist', async () => {
    const service = new EventTrackingReportService(
      { findOne: vi.fn().mockResolvedValue(null) } as unknown as Repository<Event>,
      {} as Repository<TrafficVisit>,
      {} as Repository<TrackingEvent>,
      {} as Repository<Order>,
      {} as Repository<Ticket>,
      {} as Repository<TicketTier>,
    );

    await expect(service.getAdminEventTracking(999, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects PENDING_APPROVAL and REJECTED events', async () => {
    for (const status of [EventStatus.PENDING_APPROVAL, EventStatus.REJECTED]) {
      const service = new EventTrackingReportService(
        {
          findOne: vi.fn().mockResolvedValue({
            id: 1,
            title: 'Test',
            slug: 'test',
            status,
            viewCount: 0,
          }),
        } as unknown as Repository<Event>,
        {} as Repository<TrafficVisit>,
        {} as Repository<TrackingEvent>,
        {} as Repository<Order>,
        {} as Repository<Ticket>,
        {} as Repository<TicketTier>,
      );

      await expect(service.getAdminEventTracking(1, {})).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
  });

  it('aggregates per-event tracking sources, clicks, funnel, and tier interest', async () => {
    const visitQb = createQbMock([{ source: 'FACEBOOK', visits: '10' }]);
    const orderSourceQb = createQbMock([
      { source: 'FACEBOOK', ordersCount: '2', revenue: '1000000' },
    ]);
    const orderAggQb = createQbMock([], {
      totalOrdersCreated: '3',
      paidOrdersCount: '2',
      paidRevenue: '1000000',
    });
    const orderRootQb = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      clone: vi
        .fn()
        .mockReturnValueOnce(orderSourceQb)
        .mockReturnValueOnce(orderAggQb),
    };

    const ticketQb = createQbMock([], {
      totalTicketsSold: '4',
      totalCheckedIn: '1',
    });

    const eventNameQb = createQbMock([
      { eventName: 'VIEW_EVENT', count: '12' },
      { eventName: 'CLICK_CTA', count: '5' },
      { eventName: 'ADD_TO_CART', count: '4' },
      { eventName: 'BEGIN_CHECKOUT', count: '3' },
      { eventName: 'PURCHASE', count: '2' },
    ]);
    const clickElQb = createQbMock([
      { elementKey: 'select_ticket_cta', count: '5' },
    ]);
    const tierCartQb = createQbMock([{ ticketTierId: '10', count: '4' }]);
    const trackingRootQb = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      clone: vi
        .fn()
        .mockReturnValueOnce(eventNameQb)
        .mockReturnValueOnce(clickElQb)
        .mockReturnValueOnce(tierCartQb),
    };

    const service = new EventTrackingReportService(
      {
        findOne: vi.fn().mockResolvedValue({
          id: 50,
          title: 'Concert',
          slug: 'concert',
          status: EventStatus.PUBLISHED,
          viewCount: 999,
        }),
      } as unknown as Repository<Event>,
      { createQueryBuilder: () => visitQb } as unknown as Repository<TrafficVisit>,
      { createQueryBuilder: () => trackingRootQb } as unknown as Repository<TrackingEvent>,
      { createQueryBuilder: () => orderRootQb } as unknown as Repository<Order>,
      { createQueryBuilder: () => ticketQb } as unknown as Repository<Ticket>,
      {
        find: vi.fn().mockResolvedValue([
          { id: 10, name: 'VIP', soldQuantity: 4, totalQuantity: 100 },
        ]),
      } as unknown as Repository<TicketTier>,
    );

    const res = await service.getAdminEventTracking(50, { days: 30 });
    expect(res.funnel.viewSource).toBe('tracking');
    expect(res.funnel.totalViews).toBe(12);
    expect(res.trafficSources).toEqual([
      {
        source: 'FACEBOOK',
        visits: 10,
        sharePercent: 100,
        ordersCount: 2,
        revenue: 1000000,
        revenueSharePercent: 100,
        conversionRate: 20,
      },
    ]);
    expect(res.clickBreakdown).toEqual([
      { elementKey: 'select_ticket_cta', count: 5 },
    ]);
    expect(res.tierInterest).toEqual([
      {
        ticketTierId: 10,
        tierName: 'VIP',
        addToCartCount: 4,
        soldQuantity: 4,
        totalQuantity: 100,
      },
    ]);
  });
});
