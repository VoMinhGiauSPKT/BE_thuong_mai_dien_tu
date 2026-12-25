import { monitorEventLoopDelay } from 'node:perf_hooks';
import {
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Counter, Histogram, UpDownCounter } from '@opentelemetry/api';
import {
  AggregationTemporalityPreference,
  OTLPMetricExporter,
} from '@opentelemetry/exporter-metrics-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
  ATTR_SERVICE_NAME,
} from '@opentelemetry/semantic-conventions';
import {
  HTTP_DURATION_HISTOGRAM_BUCKETS,
  LATENCY_TREND_POINTS,
  MAX_METRICS_BUFFER_SIZE,
  MIN_OTEL_EXPORT_INTERVAL_MS,
  OTEL_DEFAULT_SERVICE_NAME,
  OTEL_EXPORT_INTERVAL_MS,
} from './dashboard.constants.js';

interface RequestMetricEntry {
  timestamp: number;
  latencyMs: number;
  statusCode: number;
}

export interface RecordMetricContext {
  method?: string;
  route?: string;
}

@Injectable()
export class SystemMetricsService implements OnModuleDestroy {
  private readonly logger = new Logger(SystemMetricsService.name);
  private readonly startedAt = new Date();
  private readonly buffer: Array<RequestMetricEntry | undefined> = Array.from<
    RequestMetricEntry | undefined
  >({ length: MAX_METRICS_BUFFER_SIZE });
  private writeIndex = 0;
  private sampleCount = 0;
  private totalRequests = 0;

  private meterProvider: MeterProvider | null = null;
  private eventLoopHistogram: ReturnType<typeof monitorEventLoopDelay> | null = null;
  private requestDurationHistogram: Histogram | null = null;
  private requestCounter: Counter | null = null;
  private activeRequestsCounter: UpDownCounter | null = null;

  constructor(@Optional() private readonly configService?: ConfigService) {
    this.initOtelMetrics();
  }

  private parseOtelHeaders(rawHeaders?: string): Record<string, string> {
    const headers: Record<string, string> = {};
    if (!rawHeaders) return headers;

    for (const pair of rawHeaders.split(',')) {
      const trimmed = pair.trim();
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();
      if (key && value) {
        headers[key] = value;
      }
    }

    return headers;
  }

  private getExportIntervalMs(): number {
    const raw = Number(
      this.configService?.get<string>(
        'OTEL_EXPORT_INTERVAL_MS',
        String(OTEL_EXPORT_INTERVAL_MS),
      ),
    );
    if (!Number.isFinite(raw) || raw <= 0) {
      return OTEL_EXPORT_INTERVAL_MS;
    }
    return Math.max(MIN_OTEL_EXPORT_INTERVAL_MS, Math.round(raw));
  }

  private initOtelMetrics(): void {
    const endpoint = this.configService
      ?.get<string>('OTEL_EXPORTER_OTLP_ENDPOINT')
      ?.trim();

    if (!endpoint) {
      return;
    }

    const metricsUrl = endpoint.endsWith('/v1/metrics')
      ? endpoint
      : `${endpoint.replace(/\/+$/, '')}/v1/metrics`;
    const serviceName =
      this.configService?.get<string>('OTEL_SERVICE_NAME')?.trim() ||
      OTEL_DEFAULT_SERVICE_NAME;
    const headers = this.parseOtelHeaders(
      this.configService?.get<string>('OTEL_EXPORTER_OTLP_HEADERS'),
    );

    try {
      const exporter = new OTLPMetricExporter({
        url: metricsUrl,
        headers,
        temporalityPreference: AggregationTemporalityPreference.CUMULATIVE,
      });

      const exportIntervalMillis = this.getExportIntervalMs();
      const reader = new PeriodicExportingMetricReader({
        exporter,
        exportIntervalMillis,
      });

      this.meterProvider = new MeterProvider({
        resource: resourceFromAttributes({
          [ATTR_SERVICE_NAME]: serviceName,
        }),
        readers: [reader],
      });

      const meter = this.meterProvider.getMeter(serviceName);

      this.requestDurationHistogram = meter.createHistogram(
        'http.server.request.duration',
        {
          description: 'Duration of HTTP server requests.',
          unit: 's',
          advice: {
            explicitBucketBoundaries: HTTP_DURATION_HISTOGRAM_BUCKETS,
          },
        },
      );

      this.requestCounter = meter.createCounter('http.server.requests', {
        description: 'Total count of HTTP server requests.',
        unit: '{request}',
      });

      this.activeRequestsCounter = meter.createUpDownCounter(
        'http.server.active_requests',
        {
          description: 'Number of active HTTP server requests.',
          unit: '{request}',
        },
      );

      meter
        .createObservableGauge('process.runtime.nodejs.uptime', {
          description: 'Node.js process uptime in seconds.',
          unit: 's',
        })
        .addCallback((result) => {
          result.observe(process.uptime());
        });

      meter
        .createObservableGauge('process.runtime.nodejs.memory.heap_used', {
          description: 'Node.js V8 heap used memory in bytes.',
          unit: 'By',
        })
        .addCallback((result) => {
          result.observe(process.memoryUsage().heapUsed);
        });

      meter
        .createObservableGauge('process.runtime.nodejs.memory.heap_total', {
          description: 'Node.js V8 heap total memory in bytes.',
          unit: 'By',
        })
        .addCallback((result) => {
          result.observe(process.memoryUsage().heapTotal);
        });

      meter
        .createObservableGauge('process.runtime.nodejs.memory.rss', {
          description: 'Node.js resident set size memory in bytes.',
          unit: 'By',
        })
        .addCallback((result) => {
          result.observe(process.memoryUsage().rss);
        });

      meter
        .createObservableGauge('process.runtime.nodejs.memory.external', {
          description: 'Node.js external C++ memory in bytes.',
          unit: 'By',
        })
        .addCallback((result) => {
          result.observe(process.memoryUsage().external);
        });

      meter
        .createObservableCounter('process.runtime.nodejs.cpu.time', {
          description: 'Node.js process CPU time in seconds.',
          unit: 's',
        })
        .addCallback((result) => {
          const cpu = process.cpuUsage();
          result.observe(cpu.user / 1_000_000, { state: 'user' });
          result.observe(cpu.system / 1_000_000, { state: 'system' });
        });

      this.eventLoopHistogram = monitorEventLoopDelay({ resolution: 20 });
      this.eventLoopHistogram.enable();

      meter
        .createObservableGauge('process.runtime.nodejs.event_loop.delay.p95', {
          description: 'Node.js event loop delay p95 in seconds.',
          unit: 's',
        })
        .addCallback((result) => {
          if (!this.eventLoopHistogram) return;
          const p95Seconds = this.eventLoopHistogram.percentile(95) / 1e9;
          result.observe(Number.isFinite(p95Seconds) ? p95Seconds : 0);
          this.eventLoopHistogram.reset();
        });

      this.logger.log(
        `OTLP metrics enabled for "${serviceName}" (${exportIntervalMillis}ms)`,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to initialize OTLP metrics: ${error instanceof Error ? error.message : String(error)}`,
      );
      this.eventLoopHistogram?.disable();
      this.eventLoopHistogram = null;
      this.meterProvider = null;
      this.requestDurationHistogram = null;
      this.requestCounter = null;
      this.activeRequestsCounter = null;
    }
  }

  incrementActiveRequests(): void {
    this.activeRequestsCounter?.add(1);
  }

  decrementActiveRequests(): void {
    this.activeRequestsCounter?.add(-1);
  }

  record(
    latencyMs: number,
    statusCode: number,
    context?: RecordMetricContext,
  ): void {
    const safeLatencyMs = Math.max(0, Math.round(latencyMs));
    this.totalRequests += 1;

    this.buffer[this.writeIndex] = {
      timestamp: Date.now(),
      latencyMs: safeLatencyMs,
      statusCode,
    };
    this.writeIndex = (this.writeIndex + 1) % MAX_METRICS_BUFFER_SIZE;
    if (this.sampleCount < MAX_METRICS_BUFFER_SIZE) {
      this.sampleCount += 1;
    }

    if (this.requestDurationHistogram || this.requestCounter) {
      const attributes = {
        [ATTR_HTTP_REQUEST_METHOD]: context?.method ?? 'UNKNOWN',
        [ATTR_HTTP_ROUTE]: context?.route ?? 'UNKNOWN',
        [ATTR_HTTP_RESPONSE_STATUS_CODE]: statusCode,
      };
      this.requestDurationHistogram?.record(
        Math.max(0, latencyMs) / 1000,
        attributes,
      );
      this.requestCounter?.add(1, attributes);
    }
  }

  private getOrderedEntries(): RequestMetricEntry[] {
    if (this.sampleCount === 0) return [];

    const entries: RequestMetricEntry[] = [];
    const startIdx =
      this.sampleCount < MAX_METRICS_BUFFER_SIZE ? 0 : this.writeIndex;

    for (let i = 0; i < this.sampleCount; i++) {
      const entry = this.buffer[(startIdx + i) % MAX_METRICS_BUFFER_SIZE];
      if (entry) {
        entries.push(entry);
      }
    }

    return entries;
  }

  getHealthSummary() {
    const uptimeSeconds = Math.round(process.uptime());
    const entries = this.getOrderedEntries();
    const sampleSize = entries.length;

    let count2xx = 0;
    let count4xx = 0;
    let count5xx = 0;
    const latencies: number[] = [];

    for (const entry of entries) {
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
      const slice = entries.slice(i, i + bucketSize);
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

  async onModuleDestroy(): Promise<void> {
    this.eventLoopHistogram?.disable();
    this.eventLoopHistogram = null;

    if (!this.meterProvider) return;
    try {
      await this.meterProvider.shutdown();
    } catch (error) {
      this.logger.warn(
        `Failed to shutdown OTLP meter provider: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
