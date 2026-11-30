import { OKX_CONFIG } from '../config';
import type { Candle, Timeframe } from '../types';

export class OkxApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message || `Error OKX (${code})`);
    this.name = 'OkxApiError';
    this.code = code;
  }
}

export class NetworkFailureError extends Error {
  constructor(message = 'Fallo de red al conectar con OKX') {
    super(message);
    this.name = 'NetworkFailureError';
  }
}

interface OkxResponse<T> {
  code: string;
  msg: string;
  data: T;
}

class RestQueue {
  private chain: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const task = this.chain.then(async () => {
      const now = Date.now();
      const waitMs = Math.max(0, OKX_CONFIG.REST_QUEUE_INTERVAL_MS - (now - this.lastRequestAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      this.lastRequestAt = Date.now();
      return fn();
    });
    this.chain = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }
}

export const okxQueue = new RestQueue();

let serverOffsetMs = 0;

export function getServerNowMs(): number {
  return Date.now() + serverOffsetMs;
}

async function queuedFetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return okxQueue.enqueue(async () => {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= OKX_CONFIG.REST_MAX_RETRIES; attempt++) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      try {
        const res = await fetch(url, { signal });
        if (res.status === 429 || res.status >= 500) {
          lastErr = new NetworkFailureError(`HTTP ${res.status}`);
          if (attempt < OKX_CONFIG.REST_MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
            continue;
          }
          throw lastErr;
        }
        const json = (await res.json()) as OkxResponse<T>;
        if (json.code !== '0') {
          // OKX rate limit code 50011 -> retry up to max retries
          if (json.code === '50011' && attempt < OKX_CONFIG.REST_MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            continue;
          }
          throw new OkxApiError(json.code, json.msg || `Error OKX ${json.code}`);
        }
        return json.data;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        if (err instanceof OkxApiError) {
          throw err;
        }
        lastErr = err;
        if (attempt < OKX_CONFIG.REST_MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          continue;
        }
        throw new NetworkFailureError(
          err instanceof Error ? err.message : 'Fallo de red con OKX'
        );
      }
    }
    throw lastErr;
  });
}

export function parseOkxCandleRow(row: string[]): Candle {
  return {
    ts: Number(row[0]),
    o: Number(row[1]),
    h: Number(row[2]),
    l: Number(row[3]),
    c: Number(row[4]),
    vol: Number(row[5]),
    confirm: row[8] === '1',
  };
}

export async function syncServerTime(signal?: AbortSignal): Promise<number> {
  const data = await queuedFetchJson<Array<{ ts: string }>>(
    `${OKX_CONFIG.REST_BASE}${OKX_CONFIG.TIME_PATH}`,
    signal
  );
  const ts = Number(data?.[0]?.ts);
  if (Number.isFinite(ts) && ts > 0) {
    serverOffsetMs = ts - Date.now();
    return ts;
  }
  return Date.now();
}

export async function fetchRecentCandles(
  instId: string,
  bar: Timeframe,
  limit = OKX_CONFIG.CANDLE_LIMIT_RECENT,
  signal?: AbortSignal
): Promise<Candle[]> {
  const url = `${OKX_CONFIG.REST_BASE}${OKX_CONFIG.CANDLES_PATH}?instId=${encodeURIComponent(
    instId
  )}&bar=${encodeURIComponent(bar)}&limit=${limit}`;
  const rows = await queuedFetchJson<string[][]>(url, signal);
  const parsed = rows.map(parseOkxCandleRow);
  parsed.reverse();
  return parsed;
}

export async function fetchHistoryCandles(
  instId: string,
  bar: Timeframe,
  afterTs: number,
  limit = OKX_CONFIG.CANDLE_LIMIT_HISTORY,
  signal?: AbortSignal
): Promise<Candle[]> {
  const url = `${OKX_CONFIG.REST_BASE}${OKX_CONFIG.HISTORY_CANDLES_PATH}?instId=${encodeURIComponent(
    instId
  )}&bar=${encodeURIComponent(bar)}&after=${afterTs}&limit=${limit}`;
  const rows = await queuedFetchJson<string[][]>(url, signal);
  const parsed = rows.map(parseOkxCandleRow);
  parsed.reverse();
  return parsed;
}

function dedupeAndSortCandles(candles: Candle[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of candles) {
    const existing = map.get(c.ts);
    if (!existing || (c.confirm && !existing.confirm) || c.ts === existing.ts) {
      map.set(c.ts, c);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
}

/**
 * Fetches 500 candles (300 recent + 2 pages of 100 history-candles) for initial load.
 */
export async function fetch500Candles(
  instId: string,
  bar: Timeframe,
  signal?: AbortSignal
): Promise<Candle[]> {
  const recent = await fetchRecentCandles(instId, bar, 300, signal);
  if (recent.length === 0) return [];

  let combined = [...recent];
  let oldestTs = combined[0].ts;

  for (let page = 0; page < 2; page++) {
    const hist = await fetchHistoryCandles(instId, bar, oldestTs, 100, signal);
    if (hist.length === 0) break;
    combined = dedupeAndSortCandles([...hist, ...combined]);
    oldestTs = combined[0].ts;
  }

  return combined;
}

/**
 * Paginates history-candles up to 3000 closed candles for Validation tab.
 */
export async function fetchValidationHistory(
  instId: string,
  bar: Timeframe,
  targetClosed = OKX_CONFIG.VALIDATION_TARGET_CANDLES,
  onProgress?: (loaded: number, target: number) => void,
  signal?: AbortSignal
): Promise<Candle[]> {
  const recent = await fetchRecentCandles(instId, bar, 300, signal);
  let combined = dedupeAndSortCandles(recent).filter((c) => c.confirm);
  onProgress?.(combined.length, targetClosed);

  if (combined.length === 0) return [];
  let oldestTs = combined[0].ts;

  while (combined.length < targetClosed) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const hist = await fetchHistoryCandles(instId, bar, oldestTs, 100, signal);
    const confirmed = hist.filter((c) => c.confirm);
    if (confirmed.length === 0) break;

    const prevLen = combined.length;
    combined = dedupeAndSortCandles([...confirmed, ...combined]);
    onProgress?.(Math.min(combined.length, targetClosed), targetClosed);

    if (combined.length === prevLen || combined[0].ts >= oldestTs) {
      break;
    }
    oldestTs = combined[0].ts;
  }

  return combined.slice(-targetClosed);
}

export interface OkxTickerRow {
  instId: string;
  last: string;
  vol24h: string;
  volCcy24h: string;
}

export interface OkxInstrumentRow {
  instId: string;
  instCategory?: string;
  ctVal?: string;
  settleCcy?: string;
  state?: string;
}

export async function fetchSwapTickers(signal?: AbortSignal): Promise<OkxTickerRow[]> {
  return queuedFetchJson<OkxTickerRow[]>(
    `${OKX_CONFIG.REST_BASE}${OKX_CONFIG.TICKERS_PATH}?instType=SWAP`,
    signal
  );
}

export async function fetchSwapInstruments(signal?: AbortSignal): Promise<OkxInstrumentRow[]> {
  return queuedFetchJson<OkxInstrumentRow[]>(
    `${OKX_CONFIG.REST_BASE}${OKX_CONFIG.INSTRUMENTS_PATH}?instType=SWAP`,
    signal
  );
}
