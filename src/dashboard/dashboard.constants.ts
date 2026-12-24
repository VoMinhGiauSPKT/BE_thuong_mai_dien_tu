export const MAX_METRICS_BUFFER_SIZE = 1000;
export const DEFAULT_DASHBOARD_DAYS = 7;
export const ALLOWED_DASHBOARD_DAYS = [7, 30, 90] as const;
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
