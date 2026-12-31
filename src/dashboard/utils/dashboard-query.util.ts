import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { MS_PER_DAY } from '../../common/constants/platform.constants.js';
import { MONTHLY_BUCKET_THRESHOLD_DAYS } from '../dashboard.constants.js';

export type BucketUnit = 'day' | 'month';

function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function parseDateOnly(value: string): Date | null {
  const parts = value.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  const [y, m, d] = parts;
  const date = new Date(y, m - 1, d, 0, 0, 0, 0);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return null;
  }
  return date;
}

export function resolveDashboardDateRange(params: {
  from?: string;
  to?: string;
  days: number;
}): {
  startDate: Date;
  endDate: Date;
  prevStartDate: Date;
  prevEndDate: Date;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  bucketUnit: BucketUnit;
  labels: string[];
  spanDays: number;
} {
  let startDate: Date;
  let endDate: Date;

  const parsedFrom = params.from ? parseDateOnly(params.from) : null;
  const parsedTo = params.to ? parseDateOnly(params.to) : null;

  if (parsedFrom && parsedTo) {
    if (parsedFrom <= parsedTo) {
      startDate = parsedFrom;
      endDate = parsedTo;
    } else {
      startDate = parsedTo;
      endDate = parsedFrom;
    }
  } else {
    endDate = new Date();
    endDate.setHours(0, 0, 0, 0);
    startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - (params.days - 1));
  }

  endDate.setHours(23, 59, 59, 999);

  const startDay = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate(),
  );
  const endDay = new Date(
    endDate.getFullYear(),
    endDate.getMonth(),
    endDate.getDate(),
  );
  const spanDays =
    Math.round((endDay.getTime() - startDay.getTime()) / MS_PER_DAY) + 1;

  const prevEndDate = new Date(startDay);
  prevEndDate.setDate(prevEndDate.getDate() - 1);
  prevEndDate.setHours(23, 59, 59, 999);

  const prevStartDate = new Date(startDay);
  prevStartDate.setDate(prevStartDate.getDate() - spanDays);
  prevStartDate.setHours(0, 0, 0, 0);

  const bucketUnit: BucketUnit =
    spanDays > MONTHLY_BUCKET_THRESHOLD_DAYS ? 'month' : 'day';
  const labels: string[] = [];

  if (bucketUnit === 'month') {
    const cursor = new Date(startDay.getFullYear(), startDay.getMonth(), 1);
    const endMonth = new Date(endDay.getFullYear(), endDay.getMonth(), 1);
    while (cursor <= endMonth) {
      labels.push(formatMonthKey(cursor));
      cursor.setMonth(cursor.getMonth() + 1);
    }
  } else {
    const cursor = new Date(startDay);
    while (cursor <= endDay) {
      labels.push(formatDateKey(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return {
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
    from: formatDateKey(startDay),
    to: formatDateKey(endDay),
    prevFrom: formatDateKey(prevStartDate),
    prevTo: formatDateKey(prevEndDate),
    bucketUnit,
    labels,
    spanDays,
  };
}

export function calcChangePercent(
  current: number,
  previous: number,
): number | null {
  if (previous <= 0) {
    return current > 0 ? null : 0;
  }
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

export function toPercent(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

export function applyEventFilters<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  alias: string,
  categoryId?: number,
  city?: string,
) {
  if (categoryId !== undefined) {
    qb.andWhere(`${alias}.categoryId = :filterCategoryId`, {
      filterCategoryId: categoryId,
    });
  }
  if (city) {
    qb.andWhere(`${alias}.city = :filterCity`, { filterCity: city });
  }
  return qb;
}

export function buildTrafficSourceBreakdown(
  rows: Array<{ source: string; visits: string }>,
): Array<{ source: string; visits: number; sharePercent: number }> {
  const parsed = rows
    .map((row) => ({
      source: row.source,
      visits: Number(row.visits ?? 0),
    }))
    .filter((row) => row.visits > 0)
    .sort((a, b) => b.visits - a.visits);

  const totalVisits = parsed.reduce((sum, item) => sum + item.visits, 0);

  return parsed.map((item) => ({
    source: item.source,
    visits: item.visits,
    sharePercent: toPercent(item.visits, totalVisits),
  }));
}
