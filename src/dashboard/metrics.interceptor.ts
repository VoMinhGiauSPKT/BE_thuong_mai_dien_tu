import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { tap, type Observable } from 'rxjs';
import { SystemMetricsService } from './system-metrics.service.js';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metricsService: SystemMetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const startTime = Date.now();
    const res = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      tap({
        next: () => {
          this.metricsService.record(Date.now() - startTime, res.statusCode);
        },
        error: (err: { status?: number }) => {
          const status = typeof err?.status === 'number' ? err.status : 500;
          this.metricsService.record(Date.now() - startTime, status);
        },
      }),
    );
  }
}
