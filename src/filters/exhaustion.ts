import type { BarAnalysis } from '../types';

/**
 * Computes linear regression slope over y[0..m-1] against x = 0..m-1.
 */
export function linearSlope(values: readonly number[]): number {
  const m = values.length;
  if (m < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < m; i++) {
    const y = values[i];
    if (!Number.isFinite(y)) return 0;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const denom = m * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (m * sumXY - sumX * sumY) / denom;
}

/**
 * Agotamiento por ADX (regla tomada de crypto-quant-signal-mcp, MIT):
 * Estado alcista o bajista, ADX estrictamente entre 25 y 30,
 * y pendiente de regresión lineal de sus últimos 5 valores < -1.
 * No altera el estado principal.
 */
export function exhaustionAt(bars: readonly BarAnalysis[], idx: number): boolean {
  if (idx < 4 || idx >= bars.length) return false;
  const bar = bars[idx];
  if (bar.state !== 'alcista' && bar.state !== 'bajista') return false;
  const adx = bar.indicators.adx;
  if (!Number.isFinite(adx) || adx <= 25 || adx >= 30) return false;

  const last5 = [
    bars[idx - 4].indicators.adx,
    bars[idx - 3].indicators.adx,
    bars[idx - 2].indicators.adx,
    bars[idx - 1].indicators.adx,
    bars[idx].indicators.adx,
  ];
  return linearSlope(last5) < -1;
}

export function computeExhaustionIndices(bars: readonly BarAnalysis[]): number[] {
  const indices: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (exhaustionAt(bars, i)) {
      indices.push(bars[i].index);
    }
  }
  return indices;
}
