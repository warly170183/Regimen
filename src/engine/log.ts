import { ENGINE_VERSION, FRESHNESS_THRESHOLDS, TIMEFRAME_MAP } from '../config';
import type {
  AnalysisSummary,
  Candle,
  LiveLogEntry,
  RegimeState,
  Timeframe,
} from '../types';

// Cierres pendientes de guardar. El archivo del servidor es la única fuente del registro.
const OUTBOX_KEY = 'regimen_log_outbox_v2';
const FILE_PATH = 'data/regimen-registro.jsonl';

export type LogDraft = Omit<LiveLogEntry, 'hash' | 'prevHash'>;

export interface LogReadResult {
  entries: LiveLogEntry[];
  chainBroken: boolean;
  brokenAtIndex: number | null;
  storageError: string | null;
  filePath?: string | null;
  pending: number;
}

interface LogResponse {
  ok: boolean;
  error?: string;
  filePath?: string;
  entries: LiveLogEntry[];
  chainBroken: boolean;
  brokenAtIndex: number | null;
}

let outboxMemory: LogDraft[] = [];

function readOutbox(): LogDraft[] {
  try {
    const raw = window.localStorage.getItem(OUTBOX_KEY);
    const parsed = raw ? (JSON.parse(raw) as LogDraft[]) : [];
    return Array.isArray(parsed) ? parsed : outboxMemory;
  } catch {
    return outboxMemory;
  }
}

function writeOutbox(drafts: LogDraft[]): void {
  outboxMemory = drafts;
  try {
    window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(drafts));
  } catch {
    // Sin almacenamiento: los pendientes quedan en memoria
  }
}

let lastKnown: LogReadResult = {
  entries: [],
  chainBroken: false,
  brokenAtIndex: null,
  storageError: null,
  filePath: FILE_PATH,
  pending: 0,
};

export function initialLogState(): LogReadResult {
  return lastKnown;
}

async function request<T = LogResponse>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json()) as T & { ok: boolean; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function remember(data: LogResponse): LogReadResult {
  lastKnown = {
    entries: data.entries,
    chainBroken: data.chainBroken,
    brokenAtIndex: data.brokenAtIndex,
    storageError: null,
    filePath: data.filePath ?? FILE_PATH,
    pending: readOutbox().length,
  };
  return lastKnown;
}

function failed(err: unknown): LogReadResult {
  lastKnown = {
    ...lastKnown,
    storageError: err instanceof Error ? err.message : 'Sin conexión con el servidor',
    pending: readOutbox().length,
  };
  return lastKnown;
}

let clientChain: Promise<unknown> = Promise.resolve();

function serialized(task: () => Promise<LogReadResult>): Promise<LogReadResult> {
  const result = clientChain.then(task).catch(failed);
  clientChain = result;
  return result;
}

/** Envía lo pendiente (si lo hay) y devuelve el registro del servidor. */
export function syncLog(): Promise<LogReadResult> {
  return serialized(async () => {
    const batch = readOutbox();
    if (batch.length === 0) return remember(await request('/api/storage/log'));

    const data = await request('/api/storage/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: batch }),
    });
    const sent = new Set(batch.map((d) => d.id));
    writeOutbox(readOutbox().filter((d) => !sent.has(d.id)));
    return remember(data);
  });
}

export function clearLog(): Promise<LogReadResult> {
  return serialized(async () => {
    const data = await request('/api/storage/log', { method: 'DELETE' });
    writeOutbox([]);
    return remember(data);
  });
}

export function checkTamperDetection() {
  return request<{
    ok: boolean;
    result: { detected: boolean; alteredIndex: number; brokenAtIndex: number | null } | null;
  }>('/api/storage/log/tamper-check', { method: 'POST' }).then((d) => d.result);
}

/**
 * Append-only live candle tracker:
 * - Never records simulated/demo data.
 * - Only records if candle closed <= 180s ago according to OKX server time.
 * - Appends follow-up close lines at +5, +10, +20 bars for previously logged entries.
 * Queues the new drafts; call `syncLog` to persist them.
 */
export function trackLiveClose(params: {
  instId: string;
  tf: Timeframe;
  closedCandles: readonly Candle[];
  analysis: AnalysisSummary;
  serverNowMs: number;
  isDemo: boolean;
  jumpLambda: number;
}): LogDraft[] {
  if (params.isDemo || !params.analysis.sufficient || !params.analysis.latest) {
    return [];
  }

  const tfMs = TIMEFRAME_MAP[params.tf].durationMs;
  const latestBar = params.analysis.latest;
  const closeTs = latestBar.ts + tfMs;
  const ageMs = params.serverNowMs - closeTs;

  const outbox = readOutbox();
  const entries: LogDraft[] = [...lastKnown.entries, ...outbox];
  const added: LogDraft[] = [];
  const existingIds = new Set(entries.map((e) => e.id));

  const appendEntry = (draft: LogDraft) => {
    if (existingIds.has(draft.id)) return;
    entries.push(draft);
    added.push(draft);
    existingIds.add(draft.id);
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

  if (added.length > 0) writeOutbox([...outbox, ...added]);
  return added;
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
  const closes = entries.filter(
    (e) => e.kind === 'close' && e.engineVersion === ENGINE_VERSION
  );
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
