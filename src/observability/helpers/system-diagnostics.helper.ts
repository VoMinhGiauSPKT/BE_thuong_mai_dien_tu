import {
  LATENCY_TREND_POINTS,
  SLO_LATENCY_THRESHOLD_MS,
  SLOW_REQUEST_THRESHOLD_MS,
  TOP_DIAGNOSTIC_ROUTES_LIMIT,
} from '../observability.constants.js';

export interface RequestMetricEntry {
  timestamp: number;
  latencyMs: number;
  statusCode: number;
  method: string;
  route: string;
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

export function getPercentile(sortedAsc: number[], ratio: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.floor(sortedAsc.length * ratio)),
  );
  return sortedAsc[idx];
}

export function buildRouteMetrics(entries: RequestMetricEntry[]): {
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
    if (entry.latencyMs > SLOW_REQUEST_THRESHOLD_MS) bucket.slowCount += 1;
    if (entry.statusCode >= 500) bucket.error5xxCount += 1;
    else if (entry.statusCode >= 400) bucket.error4xxCount += 1;
  }

  const slowRoutes: SlowRouteMetric[] = [];
  const errorRoutes: ErrorRouteMetric[] = [];

  for (const item of grouped.values()) {
    const count = item.latencies.length;
    const sorted = [...item.latencies].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const avgMs = Math.round(sum / count);
    const p95Ms = getPercentile(sorted, 0.95);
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
    (a, b) =>
      b.p95Ms - a.p95Ms || b.slowCount - a.slowCount || b.count - a.count,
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

export function buildDiagnostics(params: {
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

export function buildLatencyTrend(entries: RequestMetricEntry[]): Array<{
  label: string;
  p95LatencyMs: number;
  requests: number;
}> {
  const sampleSize = entries.length;
  const bucketSize = Math.max(1, Math.ceil(sampleSize / LATENCY_TREND_POINTS));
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
    const sliceP95 = getPercentile(sliceLatencies, 0.95);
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

  return latencyTrend;
}
