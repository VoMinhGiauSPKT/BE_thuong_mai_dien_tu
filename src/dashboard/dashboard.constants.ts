export const MAX_METRICS_BUFFER_SIZE = 1000;
export const OTEL_EXPORT_INTERVAL_MS = 30_000;
export const MIN_OTEL_EXPORT_INTERVAL_MS = 1_000;
export const OTEL_DEFAULT_SERVICE_NAME = 'betmdt-backend';
export const SLO_LATENCY_THRESHOLD_MS = 300;
export const SLOW_REQUEST_THRESHOLD_MS = 500;
export const DEPENDENCY_PROBE_TIMEOUT_MS = 1_500;
export const DEPENDENCY_CACHE_TTL_MS = 10_000;
export const TOP_DIAGNOSTIC_ROUTES_LIMIT = 8;
export const HTTP_DURATION_HISTOGRAM_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.3, 0.5, 1, 2.5, 5, 10,
];
export const DEFAULT_DASHBOARD_DAYS = 7;
export const ALLOWED_DASHBOARD_DAYS = [7, 30, 90] as const;
export const MONTHLY_BUCKET_THRESHOLD_DAYS = 90;
export const TOP_EVENTS_LIMIT = 5;
export const LATENCY_TREND_POINTS = 20;
export const RECENT_ALERTS_LIMIT = 10;
export const SUSPICIOUS_USERS_LIMIT = 8;
export const SUSPICIOUS_USERS_MIN_CANCELS = 2;

export const SECURITY_LOG_SORT_COLUMNS: Record<string, string> = {
  id: 'log.id',
  eventType: 'log.eventType',
  severity: 'log.severity',
  createdAt: 'log.createdAt',
};

export const FALLBACK_CITY_COORDS: Record<string, [number, number]> = {
  'TP. Hồ Chí Minh': [10.7769, 106.7009],
  'Hồ Chí Minh': [10.7769, 106.7009],
  'Hà Nội': [21.0285, 105.8542],
  'Đà Nẵng': [16.0544, 108.2022],
  'Đà Lạt': [11.9404, 108.4583],
  'Cần Thơ': [10.0452, 105.7469],
  'Hải Phòng': [20.8449, 106.6881],
  Huế: [16.4637, 107.5909],
};

export const DEFAULT_VIETNAM_CENTER_COORDS: [number, number] = [
  16.0471, 108.2068,
];
