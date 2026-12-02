import { BLOCK_SIZE, TIMEFRAME_MAP } from '../config';
import { blockAnchorTs, blockOf } from '../engine/blocks';
import type { Candle, Timeframe } from '../types';

export interface TimeframeCandleBucket {
  closedCandles: Candle[];
  formingCandle: Candle | null;
  lastClosedTs: number | null;
  lastReceivedAt: number | null;
  fromListing: boolean;
}

export function createEmptyBucket(fromListing = false): TimeframeCandleBucket {
  return {
    closedCandles: [],
    formingCandle: null,
    lastClosedTs: null,
    lastReceivedAt: null,
    fromListing,
  };
}

/**
 * Merges incoming candles into a timeframe bucket, strictly separating
 * closed candles (`confirm === true`) from the forming candle (`confirm === false`).
 * Detects missing candles (gaps) or candles that skipped confirmation.
 */
export function mergeCandlesIntoBucket(
  bucket: TimeframeCandleBucket,
  incoming: readonly Candle[],
  tf: Timeframe,
  receivedAtMs: number
): {
  bucket: TimeframeCandleBucket;
  newClosed: Candle[];
  gapDetected: boolean;
} {
  if (incoming.length === 0) {
    return { bucket, newClosed: [], gapDetected: false };
  }

  const tfMs = TIMEFRAME_MAP[tf].durationMs;
  const closedMap = new Map<number, Candle>();
  for (const c of bucket.closedCandles) {
    closedMap.set(c.ts, c);
  }

  let forming = bucket.formingCandle;
  const newClosed: Candle[] = [];
  let gapDetected = false;

  const sortedIncoming = [...incoming].sort((a, b) => a.ts - b.ts);

  for (const c of sortedIncoming) {
    if (c.confirm) {
      const existed = closedMap.has(c.ts);
      closedMap.set(c.ts, c);
      if (!existed) {
        newClosed.push(c);
      }
      if (forming && forming.ts <= c.ts) {
        forming = null;
      }
    } else {
      // Check if an older forming candle was never closed when a newer bucket started
      if (forming && c.ts > forming.ts && !closedMap.has(forming.ts)) {
        gapDetected = true;
      }
      if (!closedMap.has(c.ts)) {
        forming = c;
      }
    }
  }

  const mergedClosed = Array.from(closedMap.values()).sort((a, b) => a.ts - b.ts);

  // Detect gaps within the recent tail of closed candles (last 30 bars)
  const checkStart = Math.max(1, mergedClosed.length - 30);
  for (let i = checkStart; i < mergedClosed.length; i++) {
    const diff = mergedClosed[i].ts - mergedClosed[i - 1].ts;
    if (diff > tfMs * 1.5) {
      gapDetected = true;
      break;
    }
  }

  // Also check if forming candle jumped ahead of lastClosedTs by more than 1 bar
  const lastClosedTs =
    mergedClosed.length > 0 ? mergedClosed[mergedClosed.length - 1].ts : null;
  if (forming && lastClosedTs !== null && forming.ts - lastClosedTs > tfMs * 1.5) {
    gapDetected = true;
  }

  // Conserva desde el ancla del bloque anterior al actual
  const newestTs = lastClosedTs ?? 0;
  const keepFrom = blockAnchorTs(
    blockOf(newestTs - BLOCK_SIZE * tfMs, tf),
    tf
  );
  const trimmedClosed = mergedClosed.filter((c) => c.ts >= keepFrom);
  const fromListing = bucket.fromListing && trimmedClosed.length === mergedClosed.length;

  return {
    bucket: {
      closedCandles: trimmedClosed,
      formingCandle: forming,
      lastClosedTs:
        trimmedClosed.length > 0 ? trimmedClosed[trimmedClosed.length - 1].ts : null,
      lastReceivedAt: receivedAtMs,
      fromListing,
    },
    newClosed: newClosed.sort((a, b) => a.ts - b.ts),
    gapDetected,
  };
}
