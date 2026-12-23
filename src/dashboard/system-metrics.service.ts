import { Injectable } from '@nestjs/common';
import {
  LATENCY_TREND_POINTS,
  MAX_METRICS_BUFFER_SIZE,
} from './dashboard.constants.js';

interface RequestMetricEntry {
  timestamp: number;
  latencyMs: number;
  statusCode: number;
}

@Injectable()
export class SystemMetricsService {
  private readonly startedAt = new Date();
  private readonly buffer: RequestMetricEntry[] = [];
  private totalRequests = 0;

  record(latencyMs: number, statusCode: number): void {
    this.totalRequests += 1;
    this.buffer.push({
      timestamp: Date.now(),
      latencyMs: Math.max(0, Math.round(latencyMs)),
      statusCode,
    });

    if (this.buffer.length > MAX_METRICS_BUFFER_SIZE) {
      this.buffer.shift();
    }
  }

  getHealthSummary() {
    const uptimeSeconds = Math.round(process.uptime());
    const sampleSize = this.buffer.length;

    let count2xx = 0;
    let count4xx = 0;
    let count5xx = 0;
    const latencies: number[] = [];

    for (const entry of this.buffer) {
      latencies.push(entry.latencyMs);
      if (entry.statusCode >= 500) count5xx += 1;
      else if (entry.statusCode >= 400) count4xx += 1;
      else count2xx += 1;
    }

    latencies.sort((a, b) => a - b);
    const p95Index =
      latencies.length > 0
        ? Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))
        : 0;
    const p95LatencyMs = latencies.length > 0 ? latencies[p95Index] : 0;
    const errorRate =
      sampleSize > 0 ? Number(((count5xx / sampleSize) * 100).toFixed(2)) : 0;

    // Group recent buffer entries into time buckets for LineChart
    const bucketSize = Math.max(
      1,
      Math.ceil(sampleSize / LATENCY_TREND_POINTS),
    );
    const latencyTrend: Array<{
      label: string;
      p95LatencyMs: number;
      requests: number;
    }> = [];

    for (let i = 0; i < sampleSize; i += bucketSize) {
      const slice = this.buffer.slice(i, i + bucketSize);
      const sliceLatencies = slice
        .map((item) => item.latencyMs)
        .sort((a, b) => a - b);
      const sliceP95Idx = Math.min(
        sliceLatencies.length - 1,
        Math.floor(sliceLatencies.length * 0.95),
      );
      const lastTs = new Date(slice[slice.length - 1].timestamp);
      const hh = String(lastTs.getHours()).padStart(2, '0');
      const mm = String(lastTs.getMinutes()).padStart(2, '0');
      const ss = String(lastTs.getSeconds()).padStart(2, '0');

      latencyTrend.push({
        label: `${hh}:${mm}:${ss}`,
        p95LatencyMs: sliceLatencies[sliceP95Idx] ?? 0,
        requests: slice.length,
      });
    }

    return {
      uptimeSeconds,
      startedAt: this.startedAt.toISOString(),
      totalRequests: this.totalRequests,
      errorRate,
      p95LatencyMs,
      statusBreakdown: {
        '2xx': count2xx,
        '4xx': count4xx,
        '5xx': count5xx,
      },
      latencyTrend,
    };
  }
}
