import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { PaginationQueryDto } from '../dto/pagination-query.dto.js';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function toLikePattern(value: string): string {
  return `%${escapeLikePattern(value)}%`;
}

export interface PaginationMeta {
  total: number;
  page: number;
  perPage: number;
  pageCount: number;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: PaginationMeta;
}

export function buildPaginationMeta(
  total: number,
  page: number,
  perPage: number,
): PaginationMeta {
  return {
    total,
    page,
    perPage,
    pageCount: Math.max(1, Math.ceil(total / perPage)),
  };
}

export function paginateArray<T>(
  items: readonly T[],
  page = 1,
  perPage = 10,
): PaginatedResult<T> {
  const offset = (page - 1) * perPage;
  return {
    data: items.slice(offset, offset + perPage),
    meta: buildPaginationMeta(items.length, page, perPage),
  };
}

export async function paginateQuery<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  query: PaginationQueryDto,
  sortColumns: Record<string, string>,
  defaultSortColumn = `${qb.alias}.id`,
  defaultSortDirection: 'ASC' | 'DESC' = 'DESC',
): Promise<PaginatedResult<T>> {
  const page = query.page ?? 1;
  const perPage = query.perPage ?? 10;

  let hasValidSort = false;
  if (query.sort) {
    for (const item of query.sort.split(',')) {
      const [field, rawDir] = item.trim().split('.');
      const column =
        field && Object.hasOwn(sortColumns, field)
          ? sortColumns[field]
          : undefined;
      if (!column) continue;
      const direction = rawDir?.toLowerCase() === 'asc' ? 'ASC' : 'DESC';
      qb.addOrderBy(column, direction);
      hasValidSort = true;
    }
  }

  if (!hasValidSort) {
    qb.orderBy(defaultSortColumn, defaultSortDirection);
  }

  qb.skip((page - 1) * perPage).take(perPage);

  const [data, total] = await qb.getManyAndCount();

  return {
    data,
    meta: buildPaginationMeta(total, page, perPage),
  };
}
