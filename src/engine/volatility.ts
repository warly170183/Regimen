import type { VolatilityLabel, VolatilitySnapshot } from '../types';

/**
 * Causal volatility percentile over the last 200 closed candles (inclusive of current bar).
 * x = ATR(14) / close
 * percentile = 100 * (count(< x) + 0.5 * count(=== x)) / total
 * Label: <= 20 -> compresion; >= 80 -> alta; else -> normal.
 */
export function computeVolatilityAt(
  barIndex: number,
  atrRatioSeries: readonly number[],
  window = 200
): VolatilitySnapshot {
  const x = atrRatioSeries[barIndex];
  if (!Number.isFinite(x)) {
    return { ratio: 0, percentile: 50, label: 'normal' };
  }

  const start = Math.max(0, barIndex - window + 1);
  let less = 0;
  let equal = 0;
  let total = 0;

  for (let j = start; j <= barIndex; j++) {
    const v = atrRatioSeries[j];
    if (!Number.isFinite(v)) continue;
    total++;
    if (v < x) less++;
    else if (v === x) equal++;
  }

  const percentile = total > 0 ? (100 * (less + 0.5 * equal)) / total : 50;
  let label: VolatilityLabel = 'normal';
  if (percentile <= 20) label = 'compresion';
  else if (percentile >= 80) label = 'alta';

  return {
    ratio: x,
    percentile,
    label,
  };
}
