import { TIMEFRAME_MAP } from '../config';
import type { Candle, Timeframe } from '../types';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalRandom(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Generates deterministic simulated trend series as specified in Section 7:
 * start = 1000, drift = sign * (1.6 + 2.4 * sin(i / 5)),
 * normal noise std 2 on close and 1.5 on wicks.
 */
export function generateTrendSeries(
  length: number,
  direction: 1 | -1,
  seed: number,
  startTs = 1_700_000_000_000,
  stepMs = 3_600_000
): Candle[] {
  const rng = mulberry32(seed);
  const candles: Candle[] = [];
  let prevClose = 1000;

  for (let i = 0; i < length; i++) {
    const drift = direction * (1.6 + 2.4 * Math.sin(i / 5));
    const close = Math.max(10, prevClose + drift + normalRandom(rng) * 2);
    const open = prevClose;
    const bodyHigh = Math.max(open, close);
    const bodyLow = Math.min(open, close);
    const high = bodyHigh + Math.abs(normalRandom(rng) * 1.5);
    const low = Math.max(1, bodyLow - Math.abs(normalRandom(rng) * 1.5));

    candles.push({
      ts: startTs + i * stepMs,
      o: open,
      h: high,
      l: low,
      c: close,
      vol: 100 + rng() * 500,
      confirm: true,
    });
    prevClose = close;
  }

  return candles;
}

/**
 * Generates deterministic oscillating range series for tests.
 */
export function generateOscillatingRangeSeries(
  length: number,
  seed: number,
  amplitude = 28,
  period = 38,
  startTs = 1_700_000_000_000,
  stepMs = 3_600_000
): Candle[] {
  const rng = mulberry32(seed);
  const candles: Candle[] = [];
  let prevClose = 1000;

  for (let i = 0; i < length; i++) {
    const target = 1000 + amplitude * Math.sin((2 * Math.PI * i) / period);
    const close = Math.max(10, target + normalRandom(rng) * 2.2);
    const open = prevClose;
    const high = Math.max(open, close) + Math.abs(normalRandom(rng) * 1.8);
    const low = Math.max(1, Math.min(open, close) - Math.abs(normalRandom(rng) * 1.8));
    candles.push({
      ts: startTs + i * stepMs,
      o: open,
      h: high,
      l: low,
      c: close,
      vol: 120 + rng() * 400,
      confirm: true,
    });
    prevClose = close;
  }

  return candles;
}

/**
 * Generates realistic multi-regime demo OHLCV series for a given instrument and timeframe.
 */
export function generateDemoCandles(
  instId: string,
  tf: Timeframe,
  count = 500,
  nowMs = Date.now()
): Candle[] {
  const durationMs = TIMEFRAME_MAP[tf].durationMs;
  const alignedNow = Math.floor(nowMs / durationMs) * durationMs;

  let seed = 42;
  for (let i = 0; i < instId.length; i++) {
    seed = (seed * 31 + instId.charCodeAt(i)) >>> 0;
  }
  for (let i = 0; i < tf.length; i++) {
    seed = (seed * 37 + tf.charCodeAt(i)) >>> 0;
  }

  const basePriceMap: Record<string, number> = {
    'BTC-USDT-SWAP': 94500,
    'ETH-USDT-SWAP': 3320,
    'SOL-USDT-SWAP': 218,
    'XRP-USDT-SWAP': 1.48,
    'SUI-USDT-SWAP': 3.45,
  };
  const basePrice = basePriceMap[instId] ?? 120;
  const volScale = basePrice * (tf === '15m' ? 0.0032 : tf === '1H' ? 0.0055 : tf === '4H' ? 0.0095 : 0.017);

  const rng = mulberry32(seed);
  const candles: Candle[] = [];
  let price = basePrice * 0.88;
  const startTs = alignedNow - count * durationMs;

  for (let i = 0; i < count; i++) {
    // Cycle through distinct regimes across 500 candles:
    // 0..150: slow range, 150..290: uptrend, 290..390: range, 390..500: downtrend or uptrend by tf
    let regimeDrift = 0;
    let rangeMean = price;
    if (i < 150) {
      rangeMean = basePrice * 0.88;
      regimeDrift = (rangeMean - price) * 0.14 + Math.sin(i / 4) * volScale * 0.35;
    } else if (i < 300) {
      regimeDrift = volScale * (0.34 + 0.18 * Math.sin(i / 6));
    } else if (i < 410) {
      rangeMean = basePrice * 1.04;
      regimeDrift = (rangeMean - price) * 0.16 + Math.sin(i / 4) * volScale * 0.4;
    } else {
      const lateSign = tf === '15m' || tf === '4H' ? 1 : -1;
      regimeDrift = lateSign * volScale * (0.32 + 0.15 * Math.sin(i / 5));
    }

    const open = price;
    const close = Math.max(basePrice * 0.2, open + regimeDrift + normalRandom(rng) * volScale * 0.65);
    const high = Math.max(open, close) + Math.abs(normalRandom(rng)) * volScale * 0.45;
    const low = Math.max(basePrice * 0.15, Math.min(open, close) - Math.abs(normalRandom(rng)) * volScale * 0.45);

    candles.push({
      ts: startTs + i * durationMs,
      o: open,
      h: high,
      l: low,
      c: close,
      vol: Math.round((800 + rng() * 3200) * 100) / 100,
      confirm: true,
    });
    price = close;
  }

  return candles;
}
