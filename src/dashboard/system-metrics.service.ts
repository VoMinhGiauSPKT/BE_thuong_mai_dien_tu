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
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service.js';
import {
  DEPENDENCY_CACHE_TTL_MS,
  DEPENDENCY_PROBE_TIMEOUT_MS,
  HTTP_DURATION_HISTOGRAM_BUCKETS,
  LATENCY_TREND_POINTS,
  MAX_METRICS_BUFFER_SIZE,
  MIN_OTEL_EXPORT_INTERVAL_MS,
  OTEL_DEFAULT_SERVICE_NAME,
  OTEL_EXPORT_INTERVAL_MS,
  SLO_LATENCY_THRESHOLD_MS,
  SLOW_REQUEST_THRESHOLD_MS,
  TOP_DIAGNOSTIC_ROUTES_LIMIT,
} from './dashboard.constants.js';

interface RequestMetricEntry {
  timestamp: number;
  latencyMs: number;
  statusCode: number;
  method: string;
  route: string;
}

export interface RecordMetricContext {
  method?: string;
  route?: string;
}

export interface SlowRouteMetric {
  method: string;
  route: string;
  count: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  slowCount: number;
  error5xxCount: number;
  error4xxCount: number;
}

export interface ErrorRouteMetric {
  method: string;
  route: string;
  count: number;
  error5xxCount: number;
  error4xxCount: number;
  lastStatusCode: number;
  error5xxRate: number;
}

export interface DependencyHealthSnapshot {
  mysql: {
    status: 'UP' | 'DOWN' | 'UNKNOWN';
    pingMs: number | null;
  };
  redis: {
    status: 'UP' | 'DOWN' | 'DISABLED';
    pingMs: number | null;
  };
  checkedAtMs: number;
}

export interface SystemDiagnosticItem {
  id: string;
  level: 'ok' | 'warning' | 'critical';
  metric: string;
  currentValue: string;
  targetValue: string;
  title: string;
  cause: string;
  action: string;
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
  private eventLoopHistogram: ReturnType<typeof monitorEventLoopDelay> | null = null;
  private lastEventLoopLagP95Ms = 0;
  private requestDurationHistogram: Histogram | null = null;
  private requestCounter: Counter | null = null;
  private activeRequestsCounter: UpDownCounter | null = null;

  private dependencySnapshot: DependencyHealthSnapshot = {
    mysql: { status: 'UNKNOWN', pingMs: null },
    redis: { status: 'DISABLED', pingMs: null },
    checkedAtMs: 0,
  };
  private dependencyProbePromise: Promise<DependencyHealthSnapshot> | null = null;

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly redisService?: RedisService,
  ) {
    this.initEventLoopMonitor();
    this.initOtelMetrics();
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

      meter
        .createObservableGauge('process.runtime.nodejs.event_loop.delay.p95', {
          description: 'Node.js event loop delay p95 in seconds.',
          unit: 's',
        })
        .addCallback((result) => {
          result.observe(this.getCurrentEventLoopLagP95Ms(true) / 1000);
        });

      meter
        .createObservableGauge('dependency.mysql.up', {
          description: 'MySQL connection availability (1 = UP, 0 = DOWN).',
        })
        .addCallback((result) => {
          this.triggerDependencyRefreshIfStale();
          if (this.dependencySnapshot.mysql.status === 'UNKNOWN') return;
          result.observe(
            this.dependencySnapshot.mysql.status === 'UP' ? 1 : 0,
          );
        });

      meter
        .createObservableGauge('dependency.mysql.ping_duration', {
          description: 'MySQL ping round-trip duration in seconds.',
          unit: 's',
        })
        .addCallback((result) => {
          if (this.dependencySnapshot.mysql.pingMs !== null) {
            result.observe(this.dependencySnapshot.mysql.pingMs / 1000);
          }
        });

      meter
        .createObservableGauge('dependency.redis.up', {
          description: 'Redis connection availability (1 = UP, 0 = DOWN).',
        })
        .addCallback((result) => {
          this.triggerDependencyRefreshIfStale();
          if (this.dependencySnapshot.redis.status === 'DISABLED') return;
          result.observe(
            this.dependencySnapshot.redis.status === 'UP' ? 1 : 0,
          );
        });

      meter
        .createObservableGauge('dependency.redis.ping_duration', {
          description: 'Redis ping round-trip duration in seconds.',
          unit: 's',
        })
        .addCallback((result) => {
          if (this.dependencySnapshot.redis.pingMs !== null) {
            result.observe(this.dependencySnapshot.redis.pingMs / 1000);
          }
        });

      this.triggerDependencyRefreshIfStale();

      this.logger.log(
        `OTLP metrics enabled for "${serviceName}" (${exportIntervalMillis}ms)`,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to initialize OTLP metrics: ${error instanceof Error ? error.message : String(error)}`,
      );
      this.meterProvider = null;
      this.requestDurationHistogram = null;
      this.requestCounter = null;
      this.activeRequestsCounter = null;
    }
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
      if (timer) {
        clearTimeout(timer);
      }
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
      if (entry) {
        entries.push(entry);
      }
    }

    return entries;
  }

  private getPercentile(sortedAsc: number[], ratio: number): number {
    if (sortedAsc.length === 0) return 0;
    const idx = Math.min(
      sortedAsc.length - 1,
      Math.max(0, Math.floor(sortedAsc.length * ratio)),
    );
    return sortedAsc[idx];
  }

  private buildRouteMetrics(entries: RequestMetricEntry[]): {
    slowRoutes: SlowRouteMetric[];
    errorRoutes: ErrorRouteMetric[];
  } {
    const grouped = new Map<
      string,
      {
        method: string;
        route: string;
        latencies: number[];
        slowCount: number;
        error5xxCount: number;
        error4xxCount: number;
        lastStatusCode: number;
      }
    >();

    for (const entry of entries) {
      const key = `${entry.method} ${entry.route}`;
      let bucket = grouped.get(key);
      if (!bucket) {
        bucket = {
          method: entry.method,
          route: entry.route,
          latencies: [],
          slowCount: 0,
          error5xxCount: 0,
          error4xxCount: 0,
          lastStatusCode: entry.statusCode,
        };
        grouped.set(key, bucket);
      }

      bucket.latencies.push(entry.latencyMs);
      bucket.lastStatusCode = entry.statusCode;
      if (entry.latencyMs > SLOW_REQUEST_THRESHOLD_MS) {
        bucket.slowCount += 1;
      }
      if (entry.statusCode >= 500) {
        bucket.error5xxCount += 1;
      } else if (entry.statusCode >= 400) {
        bucket.error4xxCount += 1;
      }
    }

    const slowRoutes: SlowRouteMetric[] = [];
    const errorRoutes: ErrorRouteMetric[] = [];

    for (const item of grouped.values()) {
      const count = item.latencies.length;
      const sorted = [...item.latencies].sort((a, b) => a - b);
      const sum = sorted.reduce((acc, v) => acc + v, 0);
      const avgMs = Math.round(sum / count);
      const p95Ms = this.getPercentile(sorted, 0.95);
      const maxMs = sorted[sorted.length - 1] ?? 0;

      slowRoutes.push({
        method: item.method,
        route: item.route,
        count,
        avgMs,
        p95Ms,
        maxMs,
        slowCount: item.slowCount,
        error5xxCount: item.error5xxCount,
        error4xxCount: item.error4xxCount,
      });

      if (item.error5xxCount > 0 || item.error4xxCount > 0) {
        errorRoutes.push({
          method: item.method,
          route: item.route,
          count,
          error5xxCount: item.error5xxCount,
          error4xxCount: item.error4xxCount,
          lastStatusCode: item.lastStatusCode,
          error5xxRate: Number(((item.error5xxCount / count) * 100).toFixed(2)),
        });
      }
    }

    slowRoutes.sort(
      (a, b) => b.p95Ms - a.p95Ms || b.slowCount - a.slowCount || b.count - a.count,
    );
    errorRoutes.sort(
      (a, b) =>
        b.error5xxCount - a.error5xxCount ||
        b.error4xxCount - a.error4xxCount ||
        b.error5xxRate - a.error5xxRate,
    );

    return {
      slowRoutes: slowRoutes.slice(0, TOP_DIAGNOSTIC_ROUTES_LIMIT),
      errorRoutes: errorRoutes.slice(0, TOP_DIAGNOSTIC_ROUTES_LIMIT),
    };
  }

  private buildDiagnostics(params: {
    errorRate: number;
    clientErrorRate: number;
    p95LatencyMs: number;
    sloComplianceRate: number;
    eventLoopLagP95Ms: number;
    rssMb: number;
    dependencies: DependencyHealthSnapshot;
    slowRoutes: SlowRouteMetric[];
    errorRoutes: ErrorRouteMetric[];
  }): SystemDiagnosticItem[] {
    const items: SystemDiagnosticItem[] = [];
    const {
      errorRate,
      clientErrorRate,
      p95LatencyMs,
      sloComplianceRate,
      eventLoopLagP95Ms,
      rssMb,
      dependencies,
      slowRoutes,
      errorRoutes,
    } = params;

    if (dependencies.mysql.status === 'DOWN') {
      items.push({
        id: 'mysql-down',
        level: 'critical',
        metric: 'MySQL',
        currentValue: 'DOWN',
        targetValue: 'UP (< 50 ms)',
        title: 'Mất kết nối cơ sở dữ liệu MySQL',
        cause:
          'Dịch vụ MySQL bị dừng, sai thông số DB_HOST/DB_PORT hoặc hết kết nối pool.',
        action:
          'Kiểm tra trạng thái MySQL service, thông số .env và log kết nối TypeORM ngay.',
      });
    } else if (
      dependencies.mysql.pingMs !== null &&
      dependencies.mysql.pingMs >= 100
    ) {
      items.push({
        id: 'mysql-slow',
        level: 'warning',
        metric: 'MySQL Ping',
        currentValue: `${dependencies.mysql.pingMs} ms`,
        targetValue: '< 50 ms',
        title: `Độ trễ MySQL tăng cao (${dependencies.mysql.pingMs} ms)`,
        cause: 'Query nặng, thiếu index hoặc khóa bảng đang cạnh tranh I/O.',
        action:
          'Kiểm tra các endpoint chậm gần đây và bổ sung index / tối ưu câu truy vấn SQL.',
      });
    }

    if (dependencies.redis.status === 'DOWN') {
      items.push({
        id: 'redis-down',
        level: 'warning',
        metric: 'Redis',
        currentValue: 'DOWN',
        targetValue: 'UP',
        title: 'Redis chưa sẵn sàng hoặc mất kết nối',
        cause:
          'Mạng tới Upstash/Redis bị gián đoạn hoặc REDIS_URL chưa chính xác.',
        action:
          'Kiểm tra kết nối REDIS_URL; lưu ý giữ chỗ vé 15 phút phụ thuộc Redis.',
      });
    }

    if (errorRate >= 1) {
      const topErr = errorRoutes.find((r) => r.error5xxCount > 0);
      items.push({
        id: 'http-5xx',
        level: errorRate >= 5 ? 'critical' : 'warning',
        metric: 'Lỗi Server 5xx',
        currentValue: `${errorRate}%`,
        targetValue: '< 1%',
        title: topErr
          ? `Tỷ lệ lỗi 5xx tăng tại ${topErr.method} ${topErr.route}`
          : `Tỷ lệ lỗi Server 5xx đang ở mức ${errorRate}%`,
        cause:
          'Exception chưa xử lý ở controller/service hoặc lỗi kết nối tới DB/Cloudinary/Redis.',
        action: topErr
          ? `Mở log lỗi của ${topErr.method} ${topErr.route} (mã ${topErr.lastStatusCode}) trên NestJS Observe / terminal để vá luồng xử lý.`
          : 'Kiểm tra stack trace lỗi 5xx trên NestJS Observe hoặc console backend.',
      });
    }

    if (clientErrorRate >= 15) {
      const top4xx = errorRoutes.find((r) => r.error4xxCount > 0);
      items.push({
        id: 'http-4xx',
        level: 'warning',
        metric: 'Lỗi Client/Auth 4xx',
        currentValue: `${clientErrorRate}%`,
        targetValue: '< 10%',
        title: top4xx
          ? `Phát hiện nhiều lỗi 4xx tại ${top4xx.method} ${top4xx.route}`
          : `Tỷ lệ lỗi 4xx cao (${clientErrorRate}%)`,
        cause:
          'Client gửi dữ liệu sai DTO, token hết hạn hàng loạt, URL 404 hoặc bị spam/dò API.',
        action:
          'Đối chiếu thêm bảng Nhật ký Bảo mật (Security Logs) và kiểm tra validation phía Frontend.',
      });
    }

    if (p95LatencyMs > SLOW_REQUEST_THRESHOLD_MS) {
      const slowest = slowRoutes[0];
      items.push({
        id: 'latency-high',
        level: p95LatencyMs >= 1000 ? 'critical' : 'warning',
        metric: 'p95 Latency',
        currentValue: `${p95LatencyMs} ms`,
        targetValue: `<= ${SLO_LATENCY_THRESHOLD_MS} ms`,
        title: slowest
          ? `API phản hồi chậm, tâm điểm tại ${slowest.method} ${slowest.route} (p95: ${slowest.p95Ms} ms)`
          : `p95 Latency vượt ngưỡng (${p95LatencyMs} ms)`,
        cause:
          'Truy vấn N+1, thiếu cache/pagination hoặc tác vụ chờ bên thứ ba kéo dài.',
        action: slowest
          ? `Kiểm tra SQL query và gọi ngoại tuyến trong ${slowest.method} ${slowest.route}; bổ sung index hoặc tách xử lý bất đồng bộ.`
          : 'Kiểm tra các endpoint có p95 > 500ms trong bảng xếp hạng bên dưới.',
      });
    } else if (sloComplianceRate > 0 && sloComplianceRate < 95) {
      items.push({
        id: 'slo-degraded',
        level: 'warning',
        metric: `SLO <= ${SLO_LATENCY_THRESHOLD_MS}ms`,
        currentValue: `${sloComplianceRate}%`,
        targetValue: '>= 95%',
        title: `Tỷ lệ request đạt chuẩn nhanh <= ${SLO_LATENCY_THRESHOLD_MS}ms giảm còn ${sloComplianceRate}%`,
        cause: 'Một số request bị trễ cục bộ dù p95 chưa vượt 500ms.',
        action: 'Theo dõi các route đứng đầu bảng Top API chậm để tối ưu sớm.',
      });
    }

    if (eventLoopLagP95Ms >= 50) {
      items.push({
        id: 'event-loop-lag',
        level: eventLoopLagP95Ms >= 150 ? 'critical' : 'warning',
        metric: 'Event Loop Lag',
        currentValue: `${eventLoopLagP95Ms} ms`,
        targetValue: '< 20 ms',
        title: `Node.js Event Loop bị trễ (${eventLoopLagP95Ms} ms)`,
        cause: 'Có tác vụ đồng bộ nặng hoặc CPU quá tải đang chặn luồng chính.',
        action:
          'Kiểm tra vòng lặp xử lý lớn, nén/parse JSON nặng hoặc tăng tài nguyên CPU.',
      });
    }

    if (rssMb >= 512) {
      items.push({
        id: 'memory-rss',
        level: rssMb >= 1024 ? 'critical' : 'warning',
        metric: 'Memory RSS',
        currentValue: `${rssMb} MB`,
        targetValue: '< 512 MB',
        title: `Bộ nhớ tiến trình RSS ở mức cao (${rssMb} MB)`,
        cause:
          'Tải lượng lớn bản ghi vào RAM hoặc có rò rỉ bộ nhớ / cache chưa giải phóng.',
        action:
          'Kiểm tra giới hạn phân trang và biểu đồ xu hướng RSS trên Grafana theo thời gian.',
      });
    }

    if (items.length === 0) {
      items.push({
        id: 'system-healthy',
        level: 'ok',
        metric: 'Toàn hệ thống',
        currentValue: 'Đạt chuẩn',
        targetValue: 'SLA >= 99.9%',
        title: 'Hệ thống đang vận hành ổn định trong ngưỡng an toàn',
        cause:
          'Tỷ lệ lỗi 5xx, độ trễ p95, Event Loop và kết nối phụ thuộc đều nằm trong giới hạn cho phép.',
        action:
          'Tiếp tục theo dõi trên Grafana Cloud khi có lưu lượng người dùng tăng đột biến.',
      });
    }

    return items;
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
      if (entry.timestamp >= oneMinuteAgo) {
        recent1mCount += 1;
      }
      if (entry.latencyMs <= SLO_LATENCY_THRESHOLD_MS) {
        fastSloCount += 1;
      }
      if (entry.latencyMs > SLOW_REQUEST_THRESHOLD_MS) {
        slowRequestsCount += 1;
      }
      if (entry.statusCode >= 500) count5xx += 1;
      else if (entry.statusCode >= 400) count4xx += 1;
      else count2xx += 1;
    }

    latencies.sort((a, b) => a - b);
    const avgLatencyMs =
      sampleSize > 0 ? Math.round(latencySum / sampleSize) : 0;
    const p50LatencyMs = this.getPercentile(latencies, 0.5);
    const p95LatencyMs = this.getPercentile(latencies, 0.95);
    const p99LatencyMs = this.getPercentile(latencies, 0.99);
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

    const { slowRoutes, errorRoutes } = this.buildRouteMetrics(entries);
    const diagnostics = this.buildDiagnostics({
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
      const sliceP95 = this.getPercentile(sliceLatencies, 0.95);
      const lastTs = new Date(slice[slice.length - 1].timestamp);
      const hh = String(lastTs.getHours()).padStart(2, '0');
      const mm = String(lastTs.getMinutes()).padStart(2, '0');
      const ss = String(lastTs.getSeconds()).padStart(2, '0');

      latencyTrend.push({
        label: `${hh}:${mm}:${ss}`,
        p95LatencyMs: sliceP95,
        requests: slice.length,
      });
    }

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
