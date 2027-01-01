import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Repository } from 'typeorm';
import type { Event } from '../../events/entities/event.entity.js';
import { AnalyticsService } from './analytics.service.js';
import type { TrackingEvent } from '../entities/tracking-event.entity.js';
import type { TrafficVisit } from '../entities/traffic-visit.entity.js';
import { TrackingEventName } from '../enums/tracking-event-name.enum.js';
import { TrafficSource } from '../enums/traffic-source.enum.js';

function createService() {
  const trafficVisitRepo = {
    findOne: vi.fn(),
    create: vi.fn((data: unknown) => data),
    save: vi.fn(async (data: unknown) => data),
  };
  const trackingEventRepo = {
    findOne: vi.fn(),
    create: vi.fn((data: unknown) => data),
    save: vi.fn(async (data: unknown) => data),
  };
  const eventRepo = {
    findOne: vi.fn(),
  };

  const service = new AnalyticsService(
    trafficVisitRepo as unknown as Repository<TrafficVisit>,
    trackingEventRepo as unknown as Repository<TrackingEvent>,
    eventRepo as unknown as Repository<Event>,
  );

  return { service, trafficVisitRepo, trackingEventRepo, eventRepo };
}

describe('AnalyticsService', () => {
  it('rejects client-submitted PURCHASE events', async () => {
    const { service } = createService();

    await expect(
      service.trackEvent({
        eventName: TrackingEventName.PURCHASE,
        eventId: 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('resolves eventSlug and records VIEW_EVENT with UTM source', async () => {
    const { service, eventRepo, trackingEventRepo } = createService();
    eventRepo.findOne.mockResolvedValue({ id: 42 });
    trackingEventRepo.findOne.mockResolvedValue(null);

    const res = await service.trackEvent({
      eventName: TrackingEventName.VIEW_EVENT,
      eventSlug: 'concert-2027',
      utmSource: 'facebook',
      utmMedium: 'social',
      utmCampaign: 'launch_2027',
      sessionKey: 'sess-1',
    });

    expect(res).toEqual({
      recorded: true,
      eventName: TrackingEventName.VIEW_EVENT,
      source: TrafficSource.FACEBOOK,
    });
    expect(trackingEventRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: 42,
        eventName: TrackingEventName.VIEW_EVENT,
        source: TrafficSource.FACEBOOK,
        utmSource: 'facebook',
        utmCampaign: 'launch_2027',
        sessionKey: 'sess-1',
      }),
    );
  });

  it('deduplicates repeated ADD_TO_CART events for same session and tier', async () => {
    const { service, trackingEventRepo } = createService();
    trackingEventRepo.findOne.mockResolvedValue({ id: 99 });

    const res = await service.trackEvent({
      eventName: TrackingEventName.ADD_TO_CART,
      eventId: 10,
      ticketTierId: 20,
      utmSource: 'tiktok',
      sessionKey: 'sess-1',
    });

    expect(res).toEqual({
      recorded: false,
      eventName: TrackingEventName.ADD_TO_CART,
      source: TrafficSource.TIKTOK,
    });
    expect(trackingEventRepo.save).not.toHaveBeenCalled();
  });

  it('records server-side PURCHASE event only once per orderId', async () => {
    const { service, trackingEventRepo } = createService();
    trackingEventRepo.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 5 });

    await service.recordPurchaseEvent({
      orderId: 77,
      eventId: 10,
      trafficSource: TrafficSource.ZALO,
      utmSource: 'zalo',
      utmCampaign: 'tet_promo',
      sessionKey: 'sess-z',
    });
    await service.recordPurchaseEvent({
      orderId: 77,
      eventId: 10,
      trafficSource: TrafficSource.ZALO,
    });

    expect(trackingEventRepo.save).toHaveBeenCalledTimes(1);
    expect(trackingEventRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 77,
        eventId: 10,
        eventName: TrackingEventName.PURCHASE,
        source: TrafficSource.ZALO,
      }),
    );
  });
});
