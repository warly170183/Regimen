import { ENGINE_VERSION, FRESHNESS_THRESHOLDS, TIMEFRAME_MAP } from '../config';
import type {
  AnalysisSummary,
  Candle,
  LiveLogEntry,
  RegimeState,
  Timeframe,
} from '../types';

const STORAGE_KEY = 'regimen_live_log_v1';

/**
 * Deterministic 64-bit FNV-1a + mixing hash in hex for append-only chain integrity.
 * Runs synchronously in pure TypeScript without external crypto dependencies.
 */
export function computeEntryHash(payload: string, prevHash: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const input = `${prevHash}|${payload}`;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0')
  );
}

function canonicalPayload(entry: Omit<LiveLogEntry, 'hash' | 'prevHash'>): string {
  return JSON.stringify([
    entry.id,
    entry.kind,
    entry.instId,
    entry.tf,
    entry.openTs,
    entry.recordedAt,
    entry.state,
    entry.prevState,
    entry.close,
    entry.atr,
    entry.confluence,
    entry.strength,
    entry.direction,
    entry.volatility,
    entry.engineVersion,
    entry.exhaustion,
    entry.hmmLabel,
    entry.hmmProb,
    entry.jumpState,
    entry.jumpLambda,
  ]);
}

export interface LogReadResult {
  entries: LiveLogEntry[];
  chainBroken: boolean;
  brokenAtIndex: number | null;
  storageError: string | null;
  filePath?: string | null;
}

export function loadLiveLog(): LogReadResult {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {
      entries: [],
      chainBroken: false,
      brokenAtIndex: null,
      storageError: 'Almacenamiento no disponible',
      filePath: null,
    };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        entries: [],
        chainBroken: false,
        brokenAtIndex: null,
        storageError: null,
        filePath: null,
      };
    }
    const parsed = JSON.parse(raw) as LiveLogEntry[];
    if (!Array.isArray(parsed)) {
      return {
        entries: [],
        chainBroken: true,
        brokenAtIndex: 0,
        storageError: null,
        filePath: null,
      };
    }
    const check = verifyLogChain(parsed);
    return {
      entries: parsed,
      chainBroken: !check.valid,
      brokenAtIndex: check.brokenAtIndex,
      storageError: null,
      filePath: null,
    };
  } catch (err) {
    return {
      entries: [],
      chainBroken: true,
      brokenAtIndex: 0,
      storageError: err instanceof Error ? err.message : 'Error leyendo el registro',
      filePath: null,
    };
  }
}

export async function loadLiveLogFromFile(): Promise<LogReadResult> {
  try {
    const res = await fetch('/api/storage/log');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      ok: boolean;
      filePath?: string;
      entries?: LiveLogEntry[];
      error?: string;
    };
    if (!data.ok || !Array.isArray(data.entries)) {
      throw new Error(data.error || 'Error leyendo archivo local');
    }
    const check = verifyLogChain(data.entries);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data.entries));
      } catch {
        // Ignore mirror quota error
      }
    }
    return {
      entries: data.entries,
      chainBroken: !check.valid,
      brokenAtIndex: check.brokenAtIndex,
      storageError: null,
      filePath: data.filePath ?? 'data/regimen-registro.jsonl',
    };
  } catch {
    return loadLiveLog();
  }
}

export async function appendLiveLogToFile(
  entries: readonly LiveLogEntry[]
): Promise<{ ok: boolean; filePath?: string; error?: string }> {
  if (entries.length === 0) return { ok: true };
  try {
    const res = await fetch('/api/storage/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      filePath?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || `HTTP ${res.status}` };
    }
    return { ok: true, filePath: data.filePath };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Error guardando en archivo local',
    };
  }
}

export async function tamperLiveLogFile(): Promise<LogReadResult> {
  try {
    const res = await fetch('/api/storage/log/tamper-test', { method: 'POST' });
    if (res.ok) {
      return await loadLiveLogFromFile();
    }
  } catch {
    // Fallback to localStorage tamper test
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) {
        const mid = Math.floor(arr.length / 2);
        arr[mid] = { ...arr[mid], close: Number(arr[mid].close) + 12.34 };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
      }
    }
  } catch {
    // Ignore
  }
  return loadLiveLog();
}

export function verifyLogChain(entries: readonly LiveLogEntry[]): {
  valid: boolean;
  brokenAtIndex: number | null;
} {
  let expectedPrev = 'GENESIS';
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.prevHash !== expectedPrev) {
      return { valid: false, brokenAtIndex: i };
    }
    const { hash, prevHash, ...rest } = e;
    const computed = computeEntryHash(canonicalPayload(rest), prevHash);
    if (hash !== computed) {
      return { valid: false, brokenAtIndex: i };
    }
    expectedPrev = hash;
  }
  return { valid: true, brokenAtIndex: null };
}

function saveLiveLog(entries: readonly LiveLogEntry[]): string | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'Almacenamiento local no disponible';
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'No se pudo guardar en el navegador';
  }
}

export function clearLiveLog(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

export async function clearLiveLogFile(): Promise<LogReadResult> {
  clearLiveLog();
  try {
    const res = await fetch('/api/storage/log', { method: 'DELETE' });
    if (res.ok) {
      return {
        entries: [],
        chainBroken: false,
        brokenAtIndex: null,
        storageError: null,
        filePath: 'data/regimen-registro.jsonl',
      };
    }
  } catch {
    // Ignore if offline
  }
  return loadLiveLog();
}

/**
 * Append-only live candle tracker:
 * - Never records simulated/demo data.
 * - Only records if candle closed <= 180s ago according to OKX server time.
 * - Never overwrites or deletes existing lines.
 * - Appends follow-up close lines at +5, +10, +20 bars for previously logged entries.
 */
export function trackLiveClose(params: {
  instId: string;
  tf: Timeframe;
  closedCandles: readonly Candle[];
  analysis: AnalysisSummary;
  serverNowMs: number;
  isDemo: boolean;
  jumpLambda: number;
}): {
  added: LiveLogEntry[];
  readResult: LogReadResult;
} {
  const readResult = loadLiveLog();
  if (params.isDemo || !params.analysis.sufficient || !params.analysis.latest) {
    return { added: [], readResult };
  }

  const tfMs = TIMEFRAME_MAP[params.tf].durationMs;
  const latestBar = params.analysis.latest;
  const closeTs = latestBar.ts + tfMs;
  const ageMs = params.serverNowMs - closeTs;

  const entries = [...readResult.entries];
  const added: LiveLogEntry[] = [];
  const existingIds = new Set(entries.map((e) => e.id));

  let prevHash = entries.length > 0 ? entries[entries.length - 1].hash : 'GENESIS';

  const appendEntry = (base: Omit<LiveLogEntry, 'hash' | 'prevHash'>) => {
    if (existingIds.has(base.id)) return;
    const hash = computeEntryHash(canonicalPayload(base), prevHash);
    const full: LiveLogEntry = { ...base, prevHash, hash };
    entries.push(full);
    added.push(full);
    existingIds.add(full.id);
    prevHash = hash;
  };

  // 1. Record current live close if within 180s of closing
  if (ageMs >= 0 && ageMs <= FRESHNESS_THRESHOLDS.LIVE_LOG_MAX_AGE_MS) {
    const id = `close:${params.instId}:${params.tf}:${latestBar.ts}`;
    appendEntry({
      id,
      kind: 'close',
      instId: params.instId,
      tf: params.tf,
      openTs: latestBar.ts,
      recordedAt: params.serverNowMs,
      state: latestBar.state,
      prevState: latestBar.prevState,
      close: latestBar.close,
      atr: latestBar.indicators.atr,
      confluence: latestBar.confluence,
      strength: latestBar.strength,
      direction: latestBar.direction,
      volatility: latestBar.volatility.label,
      engineVersion: ENGINE_VERSION,
      exhaustion: params.analysis.exhaustionActive,
      hmmLabel: params.analysis.hmmLatest?.label ?? null,
      hmmProb: params.analysis.hmmLatest?.probability ?? null,
      jumpState: params.analysis.jumpLatest,
      jumpLambda: params.jumpLambda,
    });
  }

  // 2. Backfill / append follow-up close lines for +5, +10, +20 candles
  const candleByTs = new Map<number, Candle>();
  for (const c of params.closedCandles) {
    if (c.confirm) candleByTs.set(c.ts, c);
  }

  const liveCloses = entries.filter(
    (e) => e.kind === 'close' && e.instId === params.instId && e.tf === params.tf
  );

  for (const orig of liveCloses) {
    for (const h of [5, 10, 20] as const) {
      const targetOpenTs = orig.openTs + h * tfMs;
      const targetCandle = candleByTs.get(targetOpenTs);
      if (!targetCandle) continue;
      const fId = `followup:${params.instId}:${params.tf}:${targetOpenTs}`;
      if (existingIds.has(fId)) continue;
      const barMatch = params.analysis.bars.find((b) => b.ts === targetOpenTs);
      appendEntry({
        id: fId,
        kind: 'followup',
        instId: params.instId,
        tf: params.tf,
        openTs: targetOpenTs,
        recordedAt: params.serverNowMs,
        state: barMatch?.state ?? orig.state,
        prevState: barMatch?.prevState ?? orig.prevState,
        close: targetCandle.c,
        atr: barMatch?.indicators.atr ?? orig.atr,
        confluence: barMatch?.confluence ?? null,
        strength: barMatch?.strength ?? 0,
        direction: barMatch?.direction ?? 0,
        volatility: barMatch?.volatility.label ?? 'normal',
        engineVersion: ENGINE_VERSION,
        exhaustion: false,
        hmmLabel: null,
        hmmProb: null,
        jumpState: null,
        jumpLambda: params.jumpLambda,
      });
    }
  }

  let storageError = readResult.storageError;
  if (added.length > 0) {
    storageError = saveLiveLog(entries);
  }

  const check = verifyLogChain(entries);
  return {
    added,
    readResult: {
      entries,
      chainBroken: !check.valid,
      brokenAtIndex: check.brokenAtIndex,
      storageError,
    },
  };
}

export interface LiveLogSummary {
  totalCloses: number;
  totalFollowups: number;
  coverage5: number;
  coverage10: number;
  coverage20: number;
  recalcDiffs: number;
  forwardStats: Array<{
    state: 'alcista' | 'bajista' | 'rango';
    h5: { n: number; meanAtr: number };
    h10: { n: number; meanAtr: number };
    h20: { n: number; meanAtr: number };
  }>;
}

export function summarizeLiveLog(
  entries: readonly LiveLogEntry[],
  currentAnalysisByKey: Map<string, AnalysisSummary>
): LiveLogSummary {
  const closes = entries.filter((e) => e.kind === 'close');
  const followups = entries.filter((e) => e.kind === 'followup');

  const closeByKey = new Map<string, number>();
  for (const e of entries) {
    closeByKey.set(`${e.instId}|${e.tf}|${e.openTs}`, e.close);
  }

  let cov5 = 0;
  let cov10 = 0;
  let cov20 = 0;
  let recalcDiffs = 0;

  const buckets: Record<'alcista' | 'bajista' | 'rango', Record<5 | 10 | 20, number[]>> = {
    alcista: { 5: [], 10: [], 20: [] },
    bajista: { 5: [], 10: [], 20: [] },
    rango: { 5: [], 10: [], 20: [] },
  };

  for (const c of closes) {
    const tfMs = TIMEFRAME_MAP[c.tf].durationMs;
    const analysis = currentAnalysisByKey.get(`${c.instId}|${c.tf}`);
    if (analysis) {
      const bar = analysis.bars.find((b) => b.ts === c.openTs);
      if (bar && bar.state !== c.state) {
        recalcDiffs++;
      }
    }

    const c5 = closeByKey.get(`${c.instId}|${c.tf}|${c.openTs + 5 * tfMs}`);
    const c10 = closeByKey.get(`${c.instId}|${c.tf}|${c.openTs + 10 * tfMs}`);
    const c20 = closeByKey.get(`${c.instId}|${c.tf}|${c.openTs + 20 * tfMs}`);

    if (c5 !== undefined) cov5++;
    if (c10 !== undefined) cov10++;
    if (c20 !== undefined) cov20++;

    if ((c.state === 'alcista' || c.state === 'bajista' || c.state === 'rango') && c.atr > 0) {
      const measure = (futureClose: number) => {
        if (c.state === 'alcista') return (futureClose - c.close) / c.atr;
        if (c.state === 'bajista') return (c.close - futureClose) / c.atr;
        return Math.abs(futureClose - c.close) / c.atr;
      };
      if (c5 !== undefined) buckets[c.state][5].push(measure(c5));
      if (c10 !== undefined) buckets[c.state][10].push(measure(c10));
      if (c20 !== undefined) buckets[c.state][20].push(measure(c20));
    }
  }

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

  return {
    totalCloses: closes.length,
    totalFollowups: followups.length,
    coverage5: closes.length ? (100 * cov5) / closes.length : 0,
    coverage10: closes.length ? (100 * cov10) / closes.length : 0,
    coverage20: closes.length ? (100 * cov20) / closes.length : 0,
    recalcDiffs,
    forwardStats: (['alcista', 'bajista', 'rango'] as const).map((st) => ({
      state: st,
      h5: { n: buckets[st][5].length, meanAtr: avg(buckets[st][5]) },
      h10: { n: buckets[st][10].length, meanAtr: avg(buckets[st][10]) },
      h20: { n: buckets[st][20].length, meanAtr: avg(buckets[st][20]) },
    })),
  };
}

export function exportLogJsonl(entries: readonly LiveLogEntry[]): string {
  return entries.map((e) => JSON.stringify(e)).join('\n');
}

export function exportLogCsv(entries: readonly LiveLogEntry[]): string {
  const headers = [
    'id',
    'kind',
    'instId',
    'tf',
    'openTs',
    'recordedAt',
    'state',
    'prevState',
    'close',
    'atr',
    'confluence',
    'strength',
    'direction',
    'volatility',
    'engineVersion',
    'exhaustion',
    'hmmLabel',
    'hmmProb',
    'jumpState',
    'jumpLambda',
    'prevHash',
    'hash',
  ];
  const rows = entries.map((e) =>
    [
      e.id,
      e.kind,
      e.instId,
      e.tf,
      e.openTs,
      e.recordedAt,
      e.state,
      e.prevState,
      e.close,
      e.atr,
      e.confluence ?? '',
      e.strength.toFixed(2),
      e.direction.toFixed(2),
      e.volatility,
      e.engineVersion,
      e.exhaustion,
      e.hmmLabel ?? '',
      e.hmmProb !== null ? e.hmmProb.toFixed(4) : '',
      e.jumpState ?? '',
      e.jumpLambda,
      e.prevHash,
      e.hash,
    ]
      .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}
