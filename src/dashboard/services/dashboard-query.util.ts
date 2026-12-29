import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

export function buildDateRange(days: number): {
  startDate: Date;
  labels: string[];
} {
  const startDate = new Date();
  startDate.setHours(0, 0, 0, 0);
  startDate.setDate(startDate.getDate() - (days - 1));

  const labels: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    labels.push(`${y}-${m}-${day}`);
  }

  return { startDate, labels };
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
