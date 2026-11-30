import type { Candle } from '../types';

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * EMA seeded with the simple moving average of the first `period` values.
 * Pure, causal: output[i] depends only on values[0..i].
 */
export function computeEMA(values: readonly number[], period: number): number[] {
  const n = values.length;
  const out = new Array<number>(n).fill(Number.NaN);
  if (n < period || period <= 0) return out;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let prev = sum / period;
  out[period - 1] = prev;

  const k = 2 / (period + 1);
  for (let i = period; i < n; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export interface WilderResult {
  tr: number[];
  atr: number[];
  plusDI: number[];
  minusDI: number[];
  adx: number[];
}

/**
 * Wilder smoothed ATR, +DI, -DI and ADX(14).
 * Pure, causal: index i depends only on candles[0..i].
 */
export function computeWilderDmiAtr(candles: readonly Candle[], period = 14): WilderResult {
  const n = candles.length;
  const tr = new Array<number>(n).fill(0);
  const plusDM = new Array<number>(n).fill(0);
  const minusDM = new Array<number>(n).fill(0);
  const atr = new Array<number>(n).fill(Number.NaN);
  const plusDI = new Array<number>(n).fill(Number.NaN);
  const minusDI = new Array<number>(n).fill(Number.NaN);
  const adx = new Array<number>(n).fill(Number.NaN);

  if (n === 0) {
    return { tr, atr, plusDI, minusDI, adx };
  }

  tr[0] = candles[0].h - candles[0].l;
  for (let i = 1; i < n; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const hl = cur.h - cur.l;
    const hc = Math.abs(cur.h - prev.c);
    const lc = Math.abs(cur.l - prev.c);
    tr[i] = Math.max(hl, hc, lc);

    const upMove = cur.h - prev.h;
    const downMove = prev.l - cur.l;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
  }

  if (n <= period) {
    return { tr, atr, plusDI, minusDI, adx };
  }

  // Initial Wilder sums over indices 1..period
  let smoothTR = 0;
  let smoothPlusDM = 0;
  let smoothMinusDM = 0;
  for (let i = 1; i <= period; i++) {
    smoothTR += tr[i];
    smoothPlusDM += plusDM[i];
    smoothMinusDM += minusDM[i];
  }

  const dx = new Array<number>(n).fill(Number.NaN);

  const recordDmi = (idx: number, sTR: number, sPDM: number, sMDM: number) => {
    atr[idx] = sTR / period;
    if (sTR > 0) {
      const pdi = (100 * sPDM) / sTR;
      const mdi = (100 * sMDM) / sTR;
      plusDI[idx] = pdi;
      minusDI[idx] = mdi;
      const sumDI = pdi + mdi;
      dx[idx] = sumDI > 0 ? (100 * Math.abs(pdi - mdi)) / sumDI : 0;
    } else {
      plusDI[idx] = 0;
      minusDI[idx] = 0;
      dx[idx] = 0;
    }
  };

  recordDmi(period, smoothTR, smoothPlusDM, smoothMinusDM);

  for (let i = period + 1; i < n; i++) {
    smoothTR = smoothTR - smoothTR / period + tr[i];
    smoothPlusDM = smoothPlusDM - smoothPlusDM / period + plusDM[i];
    smoothMinusDM = smoothMinusDM - smoothMinusDM / period + minusDM[i];
    recordDmi(i, smoothTR, smoothPlusDM, smoothMinusDM);
  }

  const adxStart = period * 2 - 1;
  if (n > adxStart) {
    let dxSum = 0;
    for (let i = period; i <= adxStart; i++) {
      dxSum += dx[i];
    }
    let prevAdx = dxSum / period;
    adx[adxStart] = prevAdx;
    for (let i = adxStart + 1; i < n; i++) {
      prevAdx = (prevAdx * (period - 1) + dx[i]) / period;
      adx[i] = prevAdx;
    }
  }

  return { tr, atr, plusDI, minusDI, adx };
}

/**
 * Choppiness Index (14):
 * 100 * log10(sum(TR, 14) / (maxHigh - minLow)) / log10(14)
 */
export function computeChoppiness(
  candles: readonly Candle[],
  tr: readonly number[],
  period = 14
): number[] {
  const n = candles.length;
  const out = new Array<number>(n).fill(Number.NaN);
  const logPeriod = Math.log10(period);

  for (let i = period - 1; i < n; i++) {
    let sumTr = 0;
    let maxH = -Infinity;
    let minL = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      sumTr += tr[j];
      if (candles[j].h > maxH) maxH = candles[j].h;
      if (candles[j].l < minL) minL = candles[j].l;
    }
    const range = maxH - minL;
    if (range <= 0 || sumTr <= 0) {
      out[i] = 100;
    } else {
      const val = (100 * Math.log10(sumTr / range)) / logPeriod;
      out[i] = Math.max(0, Math.min(100, val));
    }
  }
  return out;
}

/**
 * Kaufman Efficiency Ratio (20):
 * |close[i] - close[i - 20]| / sum_{k=i-19..i} |close[k] - close[k - 1]|
 */
export function computeEfficiencyRatio(closes: readonly number[], period = 20): number[] {
  const n = closes.length;
  const out = new Array<number>(n).fill(Number.NaN);

  for (let i = period; i < n; i++) {
    const net = Math.abs(closes[i] - closes[i - period]);
    let path = 0;
    for (let k = i - period + 1; k <= i; k++) {
      path += Math.abs(closes[k] - closes[k - 1]);
    }
    out[i] = path > 0 ? net / path : 0;
  }
  return out;
}
