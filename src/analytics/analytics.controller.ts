import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator.js';
import { AnalyticsService } from './analytics.service.js';
import { TrackVisitDto } from './dto/track-visit.dto.js';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Public()
  @Post('visit')
  @HttpCode(HttpStatus.OK)
  trackVisit(@Body() dto: TrackVisitDto) {
    return this.analyticsService.trackVisit(dto);
  }
}
