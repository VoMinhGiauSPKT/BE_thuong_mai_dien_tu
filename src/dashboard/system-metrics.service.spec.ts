import { MAX_METRICS_BUFFER_SIZE } from './dashboard.constants.js';
import { SystemMetricsService } from './system-metrics.service.js';

describe('SystemMetricsService', () => {
  it('records metrics and computes p95, errorRate, and statusBreakdown without OTLP config', () => {
    const service = new SystemMetricsService();

    service.record(10, 200, { method: 'GET', route: '/' });
    service.record(20, 201, { method: 'POST', route: '/orders' });
    service.record(30, 401, { method: 'GET', route: '/auth/me' });
    service.record(200, 500, { method: 'POST', route: '/orders' });

    const summary = service.getHealthSummary();

    expect(summary.totalRequests).toBe(4);
    expect(summary.statusBreakdown).toEqual({
      '2xx': 2,
      '4xx': 1,
      '5xx': 1,
    });
    expect(summary.errorRate).toBe(25);
    expect(summary.p95LatencyMs).toBe(200);
    expect(summary.latencyTrend.length).toBeGreaterThan(0);
  });

  it('evicts oldest entries in O(1) ring buffer when exceeding MAX_METRICS_BUFFER_SIZE', () => {
    const service = new SystemMetricsService();

    // First 500 entries are 500 errors with 900ms latency
    for (let i = 0; i < 500; i++) {
      service.record(900, 500, { method: 'GET', route: '/slow' });
    }

    // Next MAX_METRICS_BUFFER_SIZE entries are 200 OK with 15ms latency -> completely overwrite old 500s
    for (let i = 0; i < MAX_METRICS_BUFFER_SIZE; i++) {
      service.record(15, 200, { method: 'GET', route: '/fast' });
    }

    const summary = service.getHealthSummary();

    expect(summary.totalRequests).toBe(500 + MAX_METRICS_BUFFER_SIZE);
    expect(summary.statusBreakdown).toEqual({
      '2xx': MAX_METRICS_BUFFER_SIZE,
      '4xx': 0,
      '5xx': 0,
    });
    expect(summary.errorRate).toBe(0);
    expect(summary.p95LatencyMs).toBe(15);
  });

  it('safely tracks active requests without OTLP config', () => {
    const service = new SystemMetricsService();

    expect(() => {
      service.incrementActiveRequests();
      service.decrementActiveRequests();
    }).not.toThrow();
  });
});
