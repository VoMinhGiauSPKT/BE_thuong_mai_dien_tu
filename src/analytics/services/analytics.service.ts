import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThanOrEqual, Repository } from 'typeorm';
import { Event } from '../../events/entities/event.entity.js';
import {
  DEDUPED_TRACKING_EVENTS,
  EVENT_DEDUP_WINDOW_MS,
  VISIT_DEDUP_WINDOW_MS,
} from '../analytics.constants.js';
import { TrackEventDto } from '../dto/track-event.dto.js';
import { TrackVisitDto } from '../dto/track-visit.dto.js';
import { TrackingEvent } from '../entities/tracking-event.entity.js';
import { TrafficVisit } from '../entities/traffic-visit.entity.js';
import { TrackingEventName } from '../enums/tracking-event-name.enum.js';
import {
  resolveTrafficSource,
  TrafficSource,
} from '../enums/traffic-source.enum.js';

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @InjectRepository(TrafficVisit)
    private readonly trafficVisitRepo: Repository<TrafficVisit>,
    @InjectRepository(TrackingEvent)
    private readonly trackingEventRepo: Repository<TrackingEvent>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
  ) {}

  private async resolveEventId(
    eventId?: number,
    eventSlug?: string,
  ): Promise<number | null> {
    if (eventId !== undefined) {
      return eventId;
    }
    if (!eventSlug) {
      return null;
    }
    const event = await this.eventRepo.findOne({
      where: { slug: eventSlug },
      select: { id: true },
    });
    return event?.id ?? null;
  }

  async trackVisit(
    dto: TrackVisitDto,
  ): Promise<{ recorded: boolean; source: TrafficSource }> {
    const resolvedEventId = await this.resolveEventId(
      dto.eventId,
      dto.eventSlug,
    );
    const source = resolveTrafficSource(dto.utmSource, dto.referrer);

    if (dto.sessionKey) {
      const windowStart = new Date(Date.now() - VISIT_DEDUP_WINDOW_MS);
      const duplicate = await this.trafficVisitRepo.findOne({
        where: {
          sessionKey: dto.sessionKey,
          eventId: resolvedEventId === null ? IsNull() : resolvedEventId,
          source,
          createdAt: MoreThanOrEqual(windowStart),
        },
        select: { id: true },
      });

      if (duplicate) {
        return { recorded: false, source };
      }
    }

    const visit = this.trafficVisitRepo.create({
      eventId: resolvedEventId,
      source,
      utmSource: dto.utmSource ?? null,
      utmMedium: dto.utmMedium ?? null,
      utmCampaign: dto.utmCampaign ?? null,
      referrer: dto.referrer ?? null,
      landingPath: dto.landingPath ?? null,
      sessionKey: dto.sessionKey ?? null,
    });

    await this.trafficVisitRepo.save(visit);
    return { recorded: true, source };
  }

  async trackEvent(dto: TrackEventDto): Promise<{
    recorded: boolean;
    eventName: TrackingEventName;
    source: TrafficSource;
  }> {
    if (dto.eventName === TrackingEventName.PURCHASE) {
      throw new BadRequestException(
        'Sự kiện PURCHASE chỉ được ghi nhận từ hệ thống thanh toán',
      );
    }

    const resolvedEventId = await this.resolveEventId(
      dto.eventId,
      dto.eventSlug,
    );
    const source = resolveTrafficSource(dto.utmSource, dto.referrer);

    if (dto.sessionKey && DEDUPED_TRACKING_EVENTS.has(dto.eventName)) {
      const windowStart = new Date(Date.now() - EVENT_DEDUP_WINDOW_MS);
      const duplicate = await this.trackingEventRepo.findOne({
        where: {
          sessionKey: dto.sessionKey,
          eventName: dto.eventName,
          eventId: resolvedEventId === null ? IsNull() : resolvedEventId,
          ticketTierId: dto.ticketTierId ?? IsNull(),
          createdAt: MoreThanOrEqual(windowStart),
        },
        select: { id: true },
      });

      if (duplicate) {
        return { recorded: false, eventName: dto.eventName, source };
      }
    }

    const entry = this.trackingEventRepo.create({
      eventId: resolvedEventId,
      ticketTierId: dto.ticketTierId ?? null,
      orderId: null,
      eventName: dto.eventName,
      source,
      utmSource: dto.utmSource ?? null,
      utmMedium: dto.utmMedium ?? null,
      utmCampaign: dto.utmCampaign ?? null,
      elementKey: dto.elementKey ?? null,
      sessionKey: dto.sessionKey ?? null,
    });

    await this.trackingEventRepo.save(entry);
    return { recorded: true, eventName: dto.eventName, source };
  }

  async recordPurchaseEvent(params: {
    orderId: number;
    eventId: number;
    trafficSource: TrafficSource;
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
    sessionKey?: string | null;
  }): Promise<void> {
    try {
      const existing = await this.trackingEventRepo.findOne({
        where: {
          orderId: params.orderId,
          eventName: TrackingEventName.PURCHASE,
        },
        select: { id: true },
      });
      if (existing) {
        return;
      }

      const entry = this.trackingEventRepo.create({
        orderId: params.orderId,
        eventId: params.eventId,
        ticketTierId: null,
        eventName: TrackingEventName.PURCHASE,
        source: params.trafficSource,
        utmSource: params.utmSource ?? null,
        utmMedium: params.utmMedium ?? null,
        utmCampaign: params.utmCampaign ?? null,
        elementKey: null,
        sessionKey: params.sessionKey ?? null,
      });

      await this.trackingEventRepo.save(entry);
    } catch (error) {
      this.logger.warn(
        `Failed to record PURCHASE tracking event for orderId=${params.orderId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
