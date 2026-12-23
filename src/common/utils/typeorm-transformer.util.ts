import type { ValueTransformer } from 'typeorm';

/** Converts TypeORM MySQL DECIMAL values to JS numbers (defaults to 0 when null). */
export const decimalTransformer: ValueTransformer = {
  to: (value: number) => value,
  from: (value: string | number | null | undefined): number =>
    value === null || value === undefined ? 0 : Number(value),
};

/** Converts nullable TypeORM MySQL DECIMAL values to JS numbers or null. */
export const nullableDecimalTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | number | null | undefined): number | null =>
    value === null || value === undefined ? null : Number(value),
};
