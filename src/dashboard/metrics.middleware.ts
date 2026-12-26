import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { SystemMetricsService } from './system-metrics.service.js';

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  constructor(private readonly metricsService: SystemMetricsService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    if (req.method === 'OPTIONS') {
      next();
      return;
    }

    const startNs = process.hrtime.bigint();
    let settled = false;
    this.metricsService.incrementActiveRequests();

    const finishActive = () => {
      if (settled) return;
      settled = true;
      this.metricsService.decrementActiveRequests();
    };

    res.on('finish', () => {
      finishActive();

      const routeObj = req.route as { path?: unknown } | undefined;
      if (!routeObj || typeof routeObj.path !== 'string') {
        return;
      }

      const route = `${req.baseUrl || ''}${routeObj.path}`;
      const latencyMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;

      this.metricsService.record(latencyMs, res.statusCode, {
        method: req.method,
        route,
      });
    });

    res.on('close', finishActive);

    next();
  }
}
