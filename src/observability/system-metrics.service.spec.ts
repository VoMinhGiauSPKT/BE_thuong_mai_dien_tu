import { vi } from 'vitest';
import {
  MAX_METRICS_BUFFER_SIZE,
  SLOW_REQUEST_THRESHOLD_MS,
} from './observability.constants.js';
import { SystemMetricsService } from './system-metrics.service.js';

describe('SystemMetricsService', () => {
  it('records per-route metrics, SLO, split 4xx/5xx error rates, and actionable diagnostics', async () => {
    const service = new SystemMetricsService();

    service.record(10, 200, { method: 'GET', route: '/events' });
    service.record(20, 201, { method: 'POST', route: '/orders' });
    service.record(30, 401, { method: 'GET', route: '/auth/me' });
    service.record(SLOW_REQUEST_THRESHOLD_MS + 150, 500, {
      method: 'POST',
      route: '/orders',
    });

    const summary = await service.getHealthSummary();

    expect(summary.totalRequests).toBe(4);
    expect(summary.sampleSize).toBe(4);
    expect(summary.statusBreakdown).toEqual({
      '2xx': 2,
      '4xx': 1,
      '5xx': 1,
    });
    expect(summary.errorRate).toBe(25);
    expect(summary.clientErrorRate).toBe(25);
    expect(summary.availabilityRate).toBe(75);
    expect(summary.sloComplianceRate).toBe(75);
    expect(summary.slowRequestsCount).toBe(1);
    expect(summary.p95LatencyMs).toBe(SLOW_REQUEST_THRESHOLD_MS + 150);
    expect(summary.slowRoutes[0]).toMatchObject({
      method: 'POST',
      route: '/orders',
      slowCount: 1,
      error5xxCount: 1,
    });
    expect(summary.errorRoutes[0]).toMatchObject({
      method: 'POST',
      route: '/orders',
      error5xxCount: 1,
      lastStatusCode: 500,
    });
    expect(summary.diagnostics.some((item) => item.id === 'http-5xx')).toBe(
      true,
    );
    expect(summary.latencyTrend.length).toBeGreaterThan(0);

    await service.onModuleDestroy();
  });

  it('evicts oldest entries in O(1) ring buffer when exceeding MAX_METRICS_BUFFER_SIZE', async () => {
    const service = new SystemMetricsService();

    for (let i = 0; i < 500; i++) {
      service.record(900, 500, { method: 'GET', route: '/slow' });
    }

    for (let i = 0; i < MAX_METRICS_BUFFER_SIZE; i++) {
      service.record(15, 200, { method: 'GET', route: '/fast' });
    }

    const summary = await service.getHealthSummary();

    expect(summary.totalRequests).toBe(500 + MAX_METRICS_BUFFER_SIZE);
    expect(summary.statusBreakdown).toEqual({
      '2xx': MAX_METRICS_BUFFER_SIZE,
      '4xx': 0,
      '5xx': 0,
    });
    expect(summary.errorRate).toBe(0);
    expect(summary.availabilityRate).toBe(100);
    expect(summary.sloComplianceRate).toBe(100);
    expect(summary.p95LatencyMs).toBe(15);

    await service.onModuleDestroy();
  });

  it('probes MySQL and Redis dependency health safely without hanging', async () => {
    const mockDataSource = {
      isInitialized: true,
      query: vi.fn().mockResolvedValue([{ '1': 1 }]),
    };
    const mockRedisService = {
      getClient: vi.fn().mockReturnValue({
        status: 'reconnecting',
        ping: vi.fn(),
      }),
    };

    const service = new SystemMetricsService(
      undefined,
      mockDataSource as never,
      mockRedisService as never,
    );

    const summary = await service.getHealthSummary();

    expect(summary.dependencies.mysql.status).toBe('UP');
    expect(summary.dependencies.mysql.pingMs).toBeTypeOf('number');
    expect(summary.dependencies.redis).toEqual({
      status: 'DOWN',
      pingMs: null,
    });
    expect(summary.diagnostics.some((item) => item.id === 'redis-down')).toBe(
      true,
    );

    await service.onModuleDestroy();
  });

  it('safely tracks active requests without OTLP config', async () => {
    const service = new SystemMetricsService();

    service.incrementActiveRequests();
    expect((await service.getHealthSummary()).activeRequests).toBe(1);
    service.decrementActiveRequests();
    expect((await service.getHealthSummary()).activeRequests).toBe(0);

    await service.onModuleDestroy();
  });
});
