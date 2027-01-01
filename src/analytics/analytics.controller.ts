import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { UserRole } from '../common/enums/user-role.enum.js';
import { AnalyticsService } from './services/analytics.service.js';
import { GetEventTrackingQueryDto } from './dto/get-event-tracking-query.dto.js';
import { TrackEventDto } from './dto/track-event.dto.js';
import { TrackVisitDto } from './dto/track-visit.dto.js';
import { EventTrackingReportService } from './services/event-tracking-report.service.js';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Public()
  @Post('visit')
  @HttpCode(HttpStatus.OK)
  trackVisit(@Body() dto: TrackVisitDto) {
    return this.analyticsService.trackVisit(dto);
  }

  @Public()
  @Post('event')
  @HttpCode(HttpStatus.OK)
  trackEvent(@Body() dto: TrackEventDto) {
    return this.analyticsService.trackEvent(dto);
  }
}

@Controller('admin/events')
export class AdminEventTrackingController {
  constructor(
    private readonly reportService: EventTrackingReportService,
  ) {}

  @Roles(UserRole.ADMIN)
  @Get(':eventId/tracking')
  getAdminEventTracking(
    @Param('eventId', ParseIntPipe) eventId: number,
    @Query() query: GetEventTrackingQueryDto,
  ) {
    return this.reportService.getAdminEventTracking(eventId, query);
  }
}
