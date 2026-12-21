import type { ValueTransformer } from 'typeorm';

/** Converts nullable TypeORM MySQL DECIMAL values to JS numbers or null. */
export const nullableDecimalTransformer: ValueTransformer = {
  to: (value: number | null) => value,
  from: (value: string | number | null | undefined): number | null =>
    value === null || value === undefined ? null : Number(value),
};
