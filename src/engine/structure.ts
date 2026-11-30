import type { Candle, PivotPoint, RangeBox } from '../types';

export const PIVOT_K = 3;

/**
 * Detects pivots with k=3:
 * High > 3 preceding highs and >= 3 following highs.
 * Low < 3 preceding lows and <= 3 following lows.
 * Causality: a pivot at index p MUST only be used from bar i >= p + 3.
 */
export function detectPivots(candles: readonly Candle[], k = PIVOT_K): PivotPoint[] {
  const n = candles.length;
  const pivots: PivotPoint[] = [];
  if (n < k * 2 + 1) return pivots;

  for (let p = k; p <= n - 1 - k; p++) {
    const h = candles[p].h;
    const l = candles[p].l;

    let isHigh = true;
    let isLow = true;

    for (let d = 1; d <= k; d++) {
      if (!(h > candles[p - d].h && h >= candles[p + d].h)) {
        isHigh = false;
      }
      if (!(l < candles[p - d].l && l <= candles[p + d].l)) {
        isLow = false;
      }
      if (!isHigh && !isLow) break;
    }

    if (isHigh) {
      pivots.push({ index: p, ts: candles[p].ts, price: h, type: 'high' });
    }
    if (isLow) {
      pivots.push({ index: p, ts: candles[p].ts, price: l, type: 'low' });
    }
  }

  return pivots;
}

/**
 * Causal structure at bar `i`:
 * Compares the last 2 confirmed pivot highs and lows (pivot.index <= i - 3)
 * with tolerance 0.25 * ATR.
 * HH + HL = +1 if close >= lastLow.
 * LH + LL = -1 if close <= lastHigh.
 * Else 0.
 */
export function computeStructureAt(
  barIndex: number,
  close: number,
  atr: number,
  highPivots: readonly PivotPoint[],
  lowPivots: readonly PivotPoint[]
): -1 | 0 | 1 {
  if (!Number.isFinite(atr) || atr <= 0) return 0;

  // Find last 2 confirmed high pivots (index <= barIndex - PIVOT_K)
  const maxPivotIdx = barIndex - PIVOT_K;
  let h1: PivotPoint | null = null;
  let h2: PivotPoint | null = null;
  for (let j = highPivots.length - 1; j >= 0; j--) {
    const p = highPivots[j];
    if (p.index <= maxPivotIdx) {
      if (!h2) h2 = p;
      else {
        h1 = p;
        break;
      }
    }
  }

  let l1: PivotPoint | null = null;
  let l2: PivotPoint | null = null;
  for (let j = lowPivots.length - 1; j >= 0; j--) {
    const p = lowPivots[j];
    if (p.index <= maxPivotIdx) {
      if (!l2) l2 = p;
      else {
        l1 = p;
        break;
      }
    }
  }

  if (!h1 || !h2 || !l1 || !l2) return 0;

  const tol = 0.25 * atr;
  const isHH = h2.price > h1.price + tol;
  const isHL = l2.price > l1.price + tol;
  const isLH = h2.price < h1.price - tol;
  const isLL = l2.price < l1.price - tol;

  if (isHH && isHL && close >= l2.price) {
    return 1;
  }
  if (isLH && isLL && close <= h2.price) {
    return -1;
  }
  return 0;
}

/**
 * Range box at bar `barIndex`:
 * Using confirmed pivots within the last 100 candles ([barIndex - 99, barIndex]),
 * ceiling = max of last 3 pivot highs, floor = min of last 3 pivot lows.
 */
export function computeRangeBoxAt(
  barIndex: number,
  close: number,
  highPivots: readonly PivotPoint[],
  lowPivots: readonly PivotPoint[]
): RangeBox | null {
  const minIdx = Math.max(0, barIndex - 99);
  const maxPivotIdx = barIndex - PIVOT_K;

  const recentHighs: number[] = [];
  for (let j = highPivots.length - 1; j >= 0; j--) {
    const p = highPivots[j];
    if (p.index <= maxPivotIdx && p.index >= minIdx) {
      recentHighs.push(p.price);
      if (recentHighs.length === 3) break;
    }
  }

  const recentLows: number[] = [];
  for (let j = lowPivots.length - 1; j >= 0; j--) {
    const p = lowPivots[j];
    if (p.index <= maxPivotIdx && p.index >= minIdx) {
      recentLows.push(p.price);
      if (recentLows.length === 3) break;
    }
  }

  if (recentHighs.length === 0 || recentLows.length === 0) {
    return null;
  }

  const ceiling = Math.max(...recentHighs);
  const floor = Math.min(...recentLows);

  return {
    ceiling,
    floor,
    outside: close > ceiling || close < floor,
    highCount: recentHighs.length,
    lowCount: recentLows.length,
  };
}
