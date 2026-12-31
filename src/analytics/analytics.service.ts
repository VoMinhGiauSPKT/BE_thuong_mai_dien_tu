import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThanOrEqual, Repository } from 'typeorm';
import { Event } from '../events/entities/event.entity.js';
import { TrackVisitDto } from './dto/track-visit.dto.js';
import { TrafficVisit } from './entities/traffic-visit.entity.js';
import {
  resolveTrafficSource,
  TrafficSource,
} from './enums/traffic-source.enum.js';

const DEDUP_WINDOW_MS = 30 * 60 * 1000;

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(TrafficVisit)
    private readonly trafficVisitRepo: Repository<TrafficVisit>,
    @InjectRepository(Event)
    private readonly eventRepo: Repository<Event>,
  ) {}

  async trackVisit(
    dto: TrackVisitDto,
  ): Promise<{ recorded: boolean; source: TrafficSource }> {
    let resolvedEventId: number | null = dto.eventId ?? null;

    if (resolvedEventId === null && dto.eventSlug) {
      const event = await this.eventRepo.findOne({
        where: { slug: dto.eventSlug },
        select: { id: true },
      });
      resolvedEventId = event?.id ?? null;
    }

    const source = resolveTrafficSource(dto.utmSource, dto.referrer);

    if (dto.sessionKey) {
      const windowStart = new Date(Date.now() - DEDUP_WINDOW_MS);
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
}
