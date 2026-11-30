import { FRESHNESS_THRESHOLDS, TIMEFRAME_MAP } from '../config';
import type { FreshnessStatus, Timeframe } from '../types';

/**
 * Evaluates data freshness for a single timeframe against OKX server time:
 * - Atrasado: 90s after a candle close, the corresponding closed candle is still missing.
 * - Silencioso: more than 120s without receiving any data for this timeframe.
 */
export function freshness(
  tf: Timeframe,
  lastClosedTs: number | null,
  lastReceivedAt: number | null,
  serverNowMs: number
): FreshnessStatus {
  const tfMs = TIMEFRAME_MAP[tf].durationMs;
  const currentBucketOpen = Math.floor(serverNowMs / tfMs) * tfMs;
  const expectedClosedOpenTs = currentBucketOpen - tfMs;
  const msSinceExpectedClose = serverNowMs - currentBucketOpen;

  const delayed =
    lastClosedTs !== null &&
    msSinceExpectedClose >= FRESHNESS_THRESHOLDS.DELAYED_AFTER_CLOSE_MS &&
    lastClosedTs < expectedClosedOpenTs;

  const silent =
    lastReceivedAt !== null &&
    serverNowMs - lastReceivedAt > FRESHNESS_THRESHOLDS.SILENT_AFTER_DATA_MS;

  const delaySeconds =
    lastClosedTs !== null && lastClosedTs < expectedClosedOpenTs
      ? Math.max(0, Math.floor(msSinceExpectedClose / 1000))
      : 0;

  const silentSeconds =
    lastReceivedAt !== null ? Math.max(0, Math.floor((serverNowMs - lastReceivedAt) / 1000)) : 0;

  return {
    tf,
    delayed,
    silent,
    lastClosedTs,
    lastReceivedAt,
    delaySeconds,
    silentSeconds,
  };
}
