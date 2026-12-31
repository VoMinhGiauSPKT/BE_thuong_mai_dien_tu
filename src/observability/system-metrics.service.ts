import { monitorEventLoopDelay } from 'node:perf_hooks';
import {
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Counter, Histogram, UpDownCounter } from '@opentelemetry/api';
import type { MeterProvider } from '@opentelemetry/sdk-metrics';
import {
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
} from '@opentelemetry/semantic-conventions';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service.js';
import {
  DEPENDENCY_CACHE_TTL_MS,
  DEPENDENCY_PROBE_TIMEOUT_MS,
  MAX_METRICS_BUFFER_SIZE,
  SLO_LATENCY_THRESHOLD_MS,
  SLOW_REQUEST_THRESHOLD_MS,
} from './observability.constants.js';
import { createOtelMetricsBundle } from './helpers/otel-metrics.helper.js';
import {
  buildDiagnostics,
  buildLatencyTrend,
  buildRouteMetrics,
  getPercentile,
  type DependencyHealthSnapshot,
  type RequestMetricEntry,
} from './helpers/system-diagnostics.helper.js';

interface RecordMetricContext {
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
  private activeRequests = 0;

  private meterProvider: MeterProvider | null = null;
  private eventLoopHistogram: ReturnType<typeof monitorEventLoopDelay> | null =
    null;
  private lastEventLoopLagP95Ms = 0;
  private requestDurationHistogram: Histogram | null = null;
  private requestCounter: Counter | null = null;
  private activeRequestsCounter: UpDownCounter | null = null;

  private dependencySnapshot: DependencyHealthSnapshot = {
    mysql: { status: 'UNKNOWN', pingMs: null },
    redis: { status: 'DISABLED', pingMs: null },
    checkedAtMs: 0,
  };
  private dependencyProbePromise: Promise<DependencyHealthSnapshot> | null =
    null;

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly redisService?: RedisService,
  ) {
    this.initEventLoopMonitor();
    const otel = createOtelMetricsBundle({
      configService: this.configService,
      logger: this.logger,
      getEventLoopLagP95Ms: () => this.getCurrentEventLoopLagP95Ms(true),
      getDependencySnapshot: () => this.dependencySnapshot,
      triggerDependencyRefreshIfStale: () =>
        this.triggerDependencyRefreshIfStale(),
    });
    if (otel) {
      this.meterProvider = otel.meterProvider;
      this.requestDurationHistogram = otel.requestDurationHistogram;
      this.requestCounter = otel.requestCounter;
      this.activeRequestsCounter = otel.activeRequestsCounter;
    }
  }

  private initEventLoopMonitor(): void {
    try {
      this.eventLoopHistogram = monitorEventLoopDelay({ resolution: 20 });
      this.eventLoopHistogram.enable();
    } catch {
      this.eventLoopHistogram = null;
    }
  }

  private getCurrentEventLoopLagP95Ms(resetAfterRead = false): number {
    if (!this.eventLoopHistogram) {
      return this.lastEventLoopLagP95Ms;
    }
    const rawMs = this.eventLoopHistogram.percentile(95) / 1e6;
    if (Number.isFinite(rawMs) && rawMs >= 0) {
      this.lastEventLoopLagP95Ms = Number(rawMs.toFixed(2));
    }
    if (resetAfterRead) {
      this.eventLoopHistogram.reset();
    }
    return this.lastEventLoopLagP95Ms;
  }

  private async runWithTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('Dependency probe timed out'));
          }, DEPENDENCY_PROBE_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async probeMysql(): Promise<DependencyHealthSnapshot['mysql']> {
    if (!this.dataSource?.isInitialized) {
      return { status: 'UNKNOWN', pingMs: null };
    }

    const startNs = process.hrtime.bigint();
    try {
      await this.runWithTimeout(this.dataSource.query('SELECT 1'));
      const pingMs = Number(
        (Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(1),
      );
      return { status: 'UP', pingMs };
    } catch {
      return { status: 'DOWN', pingMs: null };
    }
  }

  private async probeRedis(): Promise<DependencyHealthSnapshot['redis']> {
    const client = this.redisService?.getClient();
    if (!client) {
      return { status: 'DISABLED', pingMs: null };
    }
    if (client.status !== 'ready') {
      return { status: 'DOWN', pingMs: null };
    }

    const startNs = process.hrtime.bigint();
    try {
      await this.runWithTimeout(client.ping());
      const pingMs = Number(
        (Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(1),
      );
      return { status: 'UP', pingMs };
    } catch {
      return { status: 'DOWN', pingMs: null };
    }
  }

  private async probeDependencies(
    force = false,
  ): Promise<DependencyHealthSnapshot> {
    const now = Date.now();
    if (
      !force &&
      this.dependencySnapshot.checkedAtMs > 0 &&
      now - this.dependencySnapshot.checkedAtMs < DEPENDENCY_CACHE_TTL_MS
    ) {
      return this.dependencySnapshot;
    }

    if (this.dependencyProbePromise) {
      return this.dependencyProbePromise;
    }

    this.dependencyProbePromise = (async () => {
      try {
        const [mysql, redis] = await Promise.all([
          this.probeMysql(),
          this.probeRedis(),
        ]);
        this.dependencySnapshot = {
          mysql,
          redis,
          checkedAtMs: Date.now(),
        };
        return this.dependencySnapshot;
      } finally {
        this.dependencyProbePromise = null;
      }
    })();

    return this.dependencyProbePromise;
  }

  private triggerDependencyRefreshIfStale(): void {
    const now = Date.now();
    if (
      this.dependencySnapshot.checkedAtMs > 0 &&
      now - this.dependencySnapshot.checkedAtMs < DEPENDENCY_CACHE_TTL_MS
    ) {
      return;
    }
    void this.probeDependencies(false).catch(() => undefined);
  }

  incrementActiveRequests(): void {
    this.activeRequests += 1;
    this.activeRequestsCounter?.add(1);
  }

  decrementActiveRequests(): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    this.activeRequestsCounter?.add(-1);
  }

  record(
    latencyMs: number,
    statusCode: number,
    context?: RecordMetricContext,
  ): void {
    const safeLatencyMs = Math.max(0, Math.round(latencyMs));
    const method = (context?.method ?? 'UNKNOWN').toUpperCase();
    const route = context?.route ?? 'UNMATCHED';
    this.totalRequests += 1;

    this.buffer[this.writeIndex] = {
      timestamp: Date.now(),
      latencyMs: safeLatencyMs,
      statusCode,
      method,
      route,
    };
    this.writeIndex = (this.writeIndex + 1) % MAX_METRICS_BUFFER_SIZE;
    if (this.sampleCount < MAX_METRICS_BUFFER_SIZE) {
      this.sampleCount += 1;
    }

    if (this.requestDurationHistogram || this.requestCounter) {
      const attributes = {
        [ATTR_HTTP_REQUEST_METHOD]: method,
        [ATTR_HTTP_ROUTE]: route,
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
      if (entry) entries.push(entry);
    }

    return entries;
  }

  async getHealthSummary() {
    const dependencies = await this.probeDependencies(true);
    const uptimeSeconds = Math.round(process.uptime());
    const entries = this.getOrderedEntries();
    const sampleSize = entries.length;
    const oneMinuteAgo = Date.now() - 60_000;

    let count2xx = 0;
    let count4xx = 0;
    let count5xx = 0;
    let slowRequestsCount = 0;
    let fastSloCount = 0;
    let recent1mCount = 0;
    let latencySum = 0;
    const latencies: number[] = [];

    for (const entry of entries) {
      latencies.push(entry.latencyMs);
      latencySum += entry.latencyMs;
      if (entry.timestamp >= oneMinuteAgo) recent1mCount += 1;
      if (entry.latencyMs <= SLO_LATENCY_THRESHOLD_MS) fastSloCount += 1;
      if (entry.latencyMs > SLOW_REQUEST_THRESHOLD_MS) slowRequestsCount += 1;
      if (entry.statusCode >= 500) count5xx += 1;
      else if (entry.statusCode >= 400) count4xx += 1;
      else count2xx += 1;
    }

    latencies.sort((a, b) => a - b);
    const avgLatencyMs =
      sampleSize > 0 ? Math.round(latencySum / sampleSize) : 0;
    const p50LatencyMs = getPercentile(latencies, 0.5);
    const p95LatencyMs = getPercentile(latencies, 0.95);
    const p99LatencyMs = getPercentile(latencies, 0.99);
    const maxLatencyMs =
      latencies.length > 0 ? latencies[latencies.length - 1] : 0;

    const errorRate =
      sampleSize > 0 ? Number(((count5xx / sampleSize) * 100).toFixed(2)) : 0;
    const clientErrorRate =
      sampleSize > 0 ? Number(((count4xx / sampleSize) * 100).toFixed(2)) : 0;
    const availabilityRate =
      sampleSize > 0 ? Number((100 - errorRate).toFixed(2)) : 100;
    const sloComplianceRate =
      sampleSize > 0
        ? Number(((fastSloCount / sampleSize) * 100).toFixed(2))
        : 100;
    const rps1m = Number((recent1mCount / 60).toFixed(2));

    const mem = process.memoryUsage();
    const toMb = (bytes: number) => Number((bytes / (1024 * 1024)).toFixed(1));
    const runtime = {
      rssMb: toMb(mem.rss),
      heapUsedMb: toMb(mem.heapUsed),
      heapTotalMb: toMb(mem.heapTotal),
      externalMb: toMb(mem.external),
      eventLoopLagP95Ms: this.getCurrentEventLoopLagP95Ms(false),
    };

    const { slowRoutes, errorRoutes } = buildRouteMetrics(entries);
    const diagnostics = buildDiagnostics({
      errorRate,
      clientErrorRate,
      p95LatencyMs,
      sloComplianceRate,
      eventLoopLagP95Ms: runtime.eventLoopLagP95Ms,
      rssMb: runtime.rssMb,
      dependencies,
      slowRoutes,
      errorRoutes,
    });
    const latencyTrend = buildLatencyTrend(entries);

    return {
      uptimeSeconds,
      startedAt: this.startedAt.toISOString(),
      totalRequests: this.totalRequests,
      sampleSize,
      rps1m,
      activeRequests: this.activeRequests,
      availabilityRate,
      errorRate,
      clientErrorRate,
      sloComplianceRate,
      slowRequestsCount,
      avgLatencyMs,
      p50LatencyMs,
      p95LatencyMs,
      p99LatencyMs,
      maxLatencyMs,
      statusBreakdown: {
        '2xx': count2xx,
        '4xx': count4xx,
        '5xx': count5xx,
      },
      runtime,
      dependencies: {
        mysql: dependencies.mysql,
        redis: dependencies.redis,
      },
      slowRoutes,
      errorRoutes,
      diagnostics,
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
