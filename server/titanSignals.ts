import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_JUMP_LAMBDA, ENGINE_VERSION, TIMEFRAME_MAP } from '../src/config';
import { analyzeCandles } from '../src/engine/analyze';
import { blockAnchorTs, blockOf } from '../src/engine/blocks';
import { detectPivots } from '../src/engine/structure';
import { loadCandles, type CandleHistory } from '../src/okx/rest';
import type { Candle, RegimeState, Timeframe } from '../src/types';

export const TITAN_ASSETS = ['BTC', 'ETH', 'TRX', 'SUI'] as const;
export const TITAN_TIMEFRAMES: readonly Timeframe[] = ['15m', '1H', '4H', '1Dutc'];
const CHECK_INTERVAL_MS = 60_000;

export interface TitanSignal {
  activo: string;
  instId: string;
  temporalidad: Timeframe;
  /** Apertura (ms UTC) de la vela cerrada que genera la señal. */
  openTs: number;
  generadaEn: number;
  regimen: RegimeState;
  direccion: 1 | -1 | 0;
  /** Confluencia del motor, 0..100. No es una probabilidad. */
  confianza: number | null;
  calibrada: false;
  /** Se evalúa al cierre de vela: por debajo de `inferior` o por encima de `superior`. */
  invalidacion: { inferior: number | null; superior: number | null };
  invalidacionValida: boolean;
  cierre: number;
  atr: number;
  /** Informativo: no modifica la confianza. */
  hmm: { regimen: 'alcista' | 'bajista' | 'rango'; probabilidad: number } | null;
  version: string;
}

/**
 * Alcista: último mínimo pivote confirmado. Bajista: último máximo pivote confirmado.
 * Rango: techo y suelo de la caja. Transición: ninguna.
 */
export function invalidationFor(
  state: RegimeState,
  close: number,
  closed: readonly Candle[],
  box: { floor: number; ceiling: number } | null
): Pick<TitanSignal, 'invalidacion' | 'invalidacionValida'> {
  let inferior: number | null = null;
  let superior: number | null = null;
  let required: boolean[] = [false];

  if (state === 'alcista' || state === 'bajista') {
    // detectPivots solo devuelve pivotes con sus 3 velas posteriores ya cerradas
    const type = state === 'alcista' ? 'low' : 'high';
    const pivot = detectPivots(closed)
      .filter((p) => p.type === type)
      .pop();
    if (state === 'alcista') inferior = pivot?.price ?? null;
    else superior = pivot?.price ?? null;
    required = [pivot !== undefined];
  } else if (state === 'rango') {
    inferior = box?.floor ?? null;
    superior = box?.ceiling ?? null;
    required = [inferior !== null, superior !== null];
  }

  const valid =
    required.every(Boolean) &&
    (inferior === null || close >= inferior) &&
    (superior === null || close <= superior);
  return { invalidacion: { inferior, superior }, invalidacionValida: valid };
}

/** Señal de la última vela cerrada, o `null` si no hay histórico suficiente. */
export function buildSignal(
  activo: string,
  instId: string,
  tf: Timeframe,
  history: CandleHistory,
  now: number
): TitanSignal | null {
  const closed = history.candles.filter((c) => c.confirm);
  const analysis = analyzeCandles(closed, {
    tf,
    jumpLambda: DEFAULT_JUMP_LAMBDA,
    fromListing: history.fromListing,
  });
  const bar = analysis.latest;
  if (!analysis.sufficient || !bar || bar.ts !== closed[closed.length - 1].ts) return null;

  const hmm = analysis.hmmLatest;
  return {
    activo,
    instId,
    temporalidad: tf,
    openTs: bar.ts,
    generadaEn: now,
    regimen: bar.state,
    direccion: bar.state === 'alcista' ? 1 : bar.state === 'bajista' ? -1 : 0,
    confianza: bar.confluence,
    calibrada: false,
    ...invalidationFor(bar.state, bar.close, closed, bar.rangeBox),
    cierre: bar.close,
    atr: bar.indicators.atr,
    hmm: hmm ? { regimen: hmm.label, probabilidad: hmm.probability } : null,
    version: ENGINE_VERSION,
  };
}

const signalKey = (s: TitanSignal) => `${s.instId}|${s.temporalidad}|${s.openTs}|${s.version}`;

async function readSignals(filePath: string): Promise<{ raw: string; signals: TitanSignal[] }> {
  let raw = '';
  try {
    raw = await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const signals: TitanSignal[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      signals.push(JSON.parse(line) as TitanSignal);
    } catch {
      // Línea cortada: se ignora
    }
  }
  return { raw, signals };
}

/**
 * Genera una señal por activo, temporalidad y vela cerrada. Solo usa datos reales:
 * si OKX falla no escribe nada y lo reintenta en la siguiente revisión.
 */
export function createTitanService(
  filePath: string,
  deps: { load?: typeof loadCandles; now?: () => number } = {}
) {
  const load = deps.load ?? loadCandles;
  const now = deps.now ?? Date.now;
  const cache = new Map<string, CandleHistory>();
  const latest = new Map<string, TitanSignal>();
  const errors = new Map<string, string>();
  let known: Set<string> | null = null;
  let lastCheck: number | null = null;
  let running: Promise<number> | null = null;

  function remember(s: TitanSignal) {
    const key = `${s.instId}|${s.temporalidad}`;
    const prev = latest.get(key);
    if (!prev || s.openTs >= prev.openTs) latest.set(key, s);
  }

  async function init(): Promise<Set<string>> {
    if (known) return known;
    const { signals } = await readSignals(filePath);
    signals.filter((s) => s.version === ENGINE_VERSION).forEach(remember);
    known = new Set(signals.map(signalKey));
    return known;
  }

  async function save(signal: TitanSignal): Promise<void> {
    const { raw } = await readSignals(filePath);
    const separator = raw.length > 0 && !raw.endsWith('\n') ? '\n' : '';
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.appendFile(filePath, `${separator}${JSON.stringify(signal)}\n`, 'utf-8');
  }

  async function checkOne(activo: string, tf: Timeframe): Promise<number> {
    const saved = await init();
    const instId = `${activo}-USDT-SWAP`;
    const key = `${instId}|${tf}`;
    const duration = TIMEFRAME_MAP[tf].durationMs;
    // Apertura de la vela que debería haber cerrado ya: si está guardada, no se pide nada
    const expected = Math.floor(now() / duration) * duration - duration;
    if ((latest.get(key)?.openTs ?? -1) >= expected) return 0;

    const history = await load(instId, tf, { barsBack: 0, cached: cache.get(key) });
    const closed = history.candles.filter((c) => c.confirm);
    if (closed.length === 0) return 0;
    const lastTs = closed[closed.length - 1].ts;
    const keepFrom = blockAnchorTs(blockOf(lastTs, tf), tf);
    const kept = closed.filter((c) => c.ts >= keepFrom);
    cache.set(key, {
      candles: kept,
      fromListing: history.fromListing && kept.length === closed.length,
    });
    if (saved.has(`${key}|${lastTs}|${ENGINE_VERSION}`)) return 0;

    const signal = buildSignal(activo, instId, tf, history, now());
    if (!signal) return 0;
    await save(signal);
    saved.add(signalKey(signal));
    remember(signal);
    return 1;
  }

  async function checkAll(): Promise<number> {
    let added = 0;
    for (const activo of TITAN_ASSETS) {
      for (const tf of TITAN_TIMEFRAMES) {
        const key = `${activo}|${tf}`;
        try {
          added += await checkOne(activo, tf);
          errors.delete(key);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (errors.get(key) !== message) console.warn(`Titán ${key}: ${message}`);
          errors.set(key, message);
        }
      }
    }
    lastCheck = now();
    return added;
  }

  /** No solapa revisiones: si hay una en curso, devuelve esa. */
  function check(): Promise<number> {
    running ??= checkAll().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    check,
    async snapshot() {
      await init();
      return {
        version: ENGINE_VERSION,
        ultimaRevision: lastCheck,
        errores: Object.fromEntries(errors),
        senales: Array.from(latest.values()),
      };
    },
    start(): () => void {
      const tick = () => void check().catch((err) => console.warn('Titán:', err));
      tick();
      const timer = setInterval(tick, CHECK_INTERVAL_MS);
      return () => clearInterval(timer);
    },
  };
}
