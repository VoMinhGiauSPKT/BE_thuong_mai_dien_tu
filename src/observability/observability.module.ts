import { Module } from '@nestjs/common';
import { MetricsMiddleware } from './metrics.middleware.js';
import { SystemMetricsService } from './system-metrics.service.js';

@Module({
  providers: [SystemMetricsService, MetricsMiddleware],
  exports: [SystemMetricsService, MetricsMiddleware],
})
export class ObservabilityModule {}
