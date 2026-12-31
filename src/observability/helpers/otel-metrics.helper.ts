import type { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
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
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';
import {
  HTTP_DURATION_HISTOGRAM_BUCKETS,
  MIN_OTEL_EXPORT_INTERVAL_MS,
  OTEL_DEFAULT_SERVICE_NAME,
  OTEL_EXPORT_INTERVAL_MS,
} from '../observability.constants.js';
import type { DependencyHealthSnapshot } from './system-diagnostics.helper.js';

export interface OtelMetricsBundle {
  meterProvider: MeterProvider;
  requestDurationHistogram: Histogram;
  requestCounter: Counter;
  activeRequestsCounter: UpDownCounter;
}

function parseOtelHeaders(rawHeaders?: string): Record<string, string> {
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

function getExportIntervalMs(configService?: ConfigService): number {
  const raw = Number(
    configService?.get<string>(
      'OTEL_EXPORT_INTERVAL_MS',
      String(OTEL_EXPORT_INTERVAL_MS),
    ),
  );
  if (!Number.isFinite(raw) || raw <= 0) {
    return OTEL_EXPORT_INTERVAL_MS;
  }
  return Math.max(MIN_OTEL_EXPORT_INTERVAL_MS, Math.round(raw));
}

export function createOtelMetricsBundle(params: {
  configService?: ConfigService;
  logger: Logger;
  getEventLoopLagP95Ms: () => number;
  getDependencySnapshot: () => DependencyHealthSnapshot;
  triggerDependencyRefreshIfStale: () => void;
}): OtelMetricsBundle | null {
  const endpoint = params.configService
    ?.get<string>('OTEL_EXPORTER_OTLP_ENDPOINT')
    ?.trim();

  if (!endpoint) {
    return null;
  }

  const metricsUrl = endpoint.endsWith('/v1/metrics')
    ? endpoint
    : `${endpoint.replace(/\/+$/, '')}/v1/metrics`;
  const serviceName =
    params.configService?.get<string>('OTEL_SERVICE_NAME')?.trim() ||
    OTEL_DEFAULT_SERVICE_NAME;
  const headers = parseOtelHeaders(
    params.configService?.get<string>('OTEL_EXPORTER_OTLP_HEADERS'),
  );

  try {
    const exporter = new OTLPMetricExporter({
      url: metricsUrl,
      headers,
      temporalityPreference: AggregationTemporalityPreference.CUMULATIVE,
    });

    const exportIntervalMillis = getExportIntervalMs(params.configService);
    const reader = new PeriodicExportingMetricReader({
      exporter,
      exportIntervalMillis,
    });

    const meterProvider = new MeterProvider({
      resource: resourceFromAttributes({
        [ATTR_SERVICE_NAME]: serviceName,
      }),
      readers: [reader],
    });

    const meter = meterProvider.getMeter(serviceName);

    const requestDurationHistogram = meter.createHistogram(
      'http.server.request.duration',
      {
        description: 'Duration of HTTP server requests.',
        unit: 's',
        advice: {
          explicitBucketBoundaries: HTTP_DURATION_HISTOGRAM_BUCKETS,
        },
      },
    );

    const requestCounter = meter.createCounter('http.server.requests', {
      description: 'Total count of HTTP server requests.',
      unit: '{request}',
    });

    const activeRequestsCounter = meter.createUpDownCounter(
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
        result.observe(params.getEventLoopLagP95Ms() / 1000);
      });

    meter
      .createObservableGauge('dependency.mysql.up', {
        description: 'MySQL connection availability (1 = UP, 0 = DOWN).',
      })
      .addCallback((result) => {
        params.triggerDependencyRefreshIfStale();
        const snap = params.getDependencySnapshot();
        if (snap.mysql.status === 'UNKNOWN') return;
        result.observe(snap.mysql.status === 'UP' ? 1 : 0);
      });

    meter
      .createObservableGauge('dependency.mysql.ping_duration', {
        description: 'MySQL ping round-trip duration in seconds.',
        unit: 's',
      })
      .addCallback((result) => {
        const snap = params.getDependencySnapshot();
        if (snap.mysql.pingMs !== null) {
          result.observe(snap.mysql.pingMs / 1000);
        }
      });

    meter
      .createObservableGauge('dependency.redis.up', {
        description: 'Redis connection availability (1 = UP, 0 = DOWN).',
      })
      .addCallback((result) => {
        params.triggerDependencyRefreshIfStale();
        const snap = params.getDependencySnapshot();
        if (snap.redis.status === 'DISABLED') return;
        result.observe(snap.redis.status === 'UP' ? 1 : 0);
      });

    meter
      .createObservableGauge('dependency.redis.ping_duration', {
        description: 'Redis ping round-trip duration in seconds.',
        unit: 's',
      })
      .addCallback((result) => {
        const snap = params.getDependencySnapshot();
        if (snap.redis.pingMs !== null) {
          result.observe(snap.redis.pingMs / 1000);
        }
      });

    params.triggerDependencyRefreshIfStale();
    params.logger.log(
      `OTLP metrics enabled for "${serviceName}" (${exportIntervalMillis}ms)`,
    );

    return {
      meterProvider,
      requestDurationHistogram,
      requestCounter,
      activeRequestsCounter,
    };
  } catch (error) {
    params.logger.warn(
      `Failed to initialize OTLP metrics: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}
