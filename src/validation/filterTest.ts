/** Validación del régimen como filtro. Reglas: docs/plans/2026-12-04-validacion-regimen-design.md */
import { TIMEFRAME_MAP } from '../config';
import { mulberry32 } from '../engine/demo';
import { computeWilderDmiAtr } from '../engine/indicators';
import type { Candle, RegimeState, Timeframe } from '../types';

export const RULES = {
  stopAtr: 1.5,
  targetAtr: 3,
  maxBars: 24,
  feePerSide: 0.00055,
  slippagePerSide: 0.0002,
  fundingPer8h: 0.0001,
  minDiffR: 0.1,
  minAssets: 3,
  bootstrap: 10_000,
} as const;

export const SPLIT = {
  start: Date.UTC(2023, 11, 1),
  reserved: Date.UTC(2025, 11, 1),
  end: Date.UTC(2026, 11, 1),
};

export type Group = 'favor' | 'contra' | 'rango' | 'transicion';
export type Period = 'exploracion' | 'reservado';
export type Side = 1 | -1;

export interface Trade {
  asset: string;
  period: Period;
  group: Group;
  side: Side;
  entryTs: number;
  netR: number;
  grossR: number;
}

export function simulate(
  candles: readonly Candle[],
  signal: number,
  side: Side,
  atr: number,
  barMs: number
): { netR: number; grossR: number; exitTs: number } | null {
  const last = signal + RULES.maxBars;
  if (last >= candles.length || !(atr > 0)) return null;
  // Un hueco en los datos invalida la operación
  if (candles[last].ts - candles[signal].ts !== RULES.maxBars * barMs) return null;

  const entry = candles[signal + 1].o;
  const risk = RULES.stopAtr * atr;
  const stop = entry - side * risk;
  const target = entry + side * RULES.targetAtr * atr;
  let exit = candles[last].c;
  let j = signal + 1;
  for (; j <= last; j++) {
    const c = candles[j];
    if (side * (c.o - stop) <= 0) exit = c.o;
    else if (side * (c.o - target) >= 0) exit = target;
    else if (side > 0 ? c.l <= stop : c.h >= stop) exit = stop;
    else if (side > 0 ? c.h >= target : c.l <= target) exit = target;
    else continue;
    break;
  }
  j = Math.min(j, last);

  const hours = ((j - signal) * barMs) / 3_600_000;
  const cost =
    (entry + exit) * (RULES.feePerSide + RULES.slippagePerSide) +
    entry * RULES.fundingPer8h * (hours / 8);
  const move = side * (exit - entry);
  return { netR: (move - cost) / risk, grossR: move / risk, exitTs: candles[j].ts + barMs };
}

export function groupFor(state: RegimeState, side: Side): Group {
  if (state === 'rango' || state === 'transicion') return state;
  return (state === 'alcista') === (side === 1) ? 'favor' : 'contra';
}

/** Un largo y un corto por vela, con el régimen de la última vela superior ya cerrada. */
export function buildTrades(
  asset: string,
  entry: readonly Candle[],
  entryTf: Timeframe,
  regime: ReadonlyArray<{ ts: number; state: RegimeState }>,
  regimeTf: Timeframe
): Trade[] {
  const barMs = TIMEFRAME_MAP[entryTf].durationMs;
  const regimeMs = TIMEFRAME_MAP[regimeTf].durationMs;
  const { atr } = computeWilderDmiAtr(entry);
  const trades: Trade[] = [];
  let r = -1;
  for (let i = 0; i + 1 < entry.length; i++) {
    const entryTs = entry[i + 1].ts;
    while (r + 1 < regime.length && regime[r + 1].ts + regimeMs <= entryTs) r++;
    if (entryTs < SPLIT.start || entryTs >= SPLIT.end || r < 0) continue;
    // Régimen atrasado por un hueco: no se usa
    if (entryTs - (regime[r].ts + regimeMs) >= regimeMs) continue;
    const period: Period = entryTs < SPLIT.reserved ? 'exploracion' : 'reservado';
    for (const side of [1, -1] as const) {
      const res = simulate(entry, i, side, atr[i], barMs);
      if (!res) continue;
      if (period === 'exploracion' && res.exitTs > SPLIT.reserved) continue;
      trades.push({
        asset,
        period,
        group: groupFor(regime[r].state, side),
        side,
        entryTs,
        netR: res.netR,
        grossR: res.grossR,
      });
    }
  }
  return trades;
}

export function stats(trades: readonly Trade[], key: 'netR' | 'grossR' = 'netR') {
  let sum = 0;
  for (const t of trades) sum += t[key];
  return { n: trades.length, mean: trades.length ? sum / trades.length : Number.NaN };
}

export function favorMinusContra(trades: readonly Trade[]): number {
  return (
    stats(trades.filter((t) => t.group === 'favor')).mean -
    stats(trades.filter((t) => t.group === 'contra')).mean
  );
}

/** Intervalo del 95 % remuestreando semanas enteras (las mismas para todos los activos). */
export function weeklyBootstrap(trades: readonly Trade[], seed = 1): [number, number] {
  const weeks = new Map<number, [number, number, number, number]>();
  for (const t of trades) {
    if (t.group !== 'favor' && t.group !== 'contra') continue;
    const week = Math.floor(t.entryTs / (7 * 86_400_000));
    const w = weeks.get(week) ?? [0, 0, 0, 0];
    const k = t.group === 'favor' ? 0 : 2;
    w[k] += t.netR;
    w[k + 1] += 1;
    weeks.set(week, w);
  }
  const blocks = Array.from(weeks.values());
  const rng = mulberry32(seed);
  const diffs: number[] = [];
  for (let b = 0; b < RULES.bootstrap; b++) {
    let fs = 0;
    let fn = 0;
    let cs = 0;
    let cn = 0;
    for (let i = 0; i < blocks.length; i++) {
      const w = blocks[Math.floor(rng() * blocks.length)];
      fs += w[0];
      fn += w[1];
      cs += w[2];
      cn += w[3];
    }
    if (fn && cn) diffs.push(fs / fn - cs / cn);
  }
  diffs.sort((a, b) => a - b);
  const at = (q: number) => diffs[Math.floor(q * (diffs.length - 1))] ?? Number.NaN;
  return [at(0.025), at(0.975)];
}

export function judge(trades: readonly Trade[], assets: readonly string[]) {
  const reserved = trades.filter((t) => t.period === 'reservado');
  const diff = favorMinusContra(reserved);
  const ci = weeklyBootstrap(reserved);
  const perAsset = assets.map((asset) => ({
    asset,
    diff: favorMinusContra(reserved.filter((t) => t.asset === asset)),
  }));
  const exploration = favorMinusContra(trades.filter((t) => t.period === 'exploracion'));
  const checks = {
    diferencia: diff >= RULES.minDiffR,
    intervalo: ci[0] > 0 || ci[1] < 0,
    activos: perAsset.filter((a) => a.diff > 0).length >= RULES.minAssets,
    exploracion: exploration > 0,
  };
  return { diff, ci, perAsset, exploration, checks, passed: Object.values(checks).every(Boolean) };
}
