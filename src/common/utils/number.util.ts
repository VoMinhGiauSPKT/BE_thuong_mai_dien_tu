export function roundToDecimals(value: number, decimals = 2): number {
  return Number(value.toFixed(decimals));
}

export function toPercent(
  numerator: number,
  denominator: number,
  decimals = 2,
): number {
  if (denominator <= 0) return 0;
  return roundToDecimals((numerator / denominator) * 100, decimals);
}
