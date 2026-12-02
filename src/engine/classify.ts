import {
  DEFAULT_CONFIRMATION,
  MIN_CLOSED_CANDLES,
  WARMUP_INDEX,
  WEIGHTS,
} from '../config';
import type {
  AnalysisSummary,
  BarAnalysis,
  Candle,
  CriterionDetail,
  CriterionReading,
  RegimeState,
  Timeframe,
} from '../types';
import {
  clamp01,
  computeChoppiness,
  computeEfficiencyRatio,
  computeEMA,
  computeWilderDmiAtr,
} from './indicators';
import { splitBlocks, type BlockSegment } from './blocks';
import { computeRangeBoxAt, computeStructureAt, detectPivots } from './structure';
import { computeVolatilityAt } from './volatility';

export function pickCandidateState(
  prevState: RegimeState,
  strength: number,
  direction: number
): RegimeState {
  if (prevState === 'alcista' && strength >= 50 && direction >= 25) return 'alcista';
  if (prevState === 'bajista' && strength >= 50 && direction <= -25) return 'bajista';
  if (strength >= 60 && direction >= 50) return 'alcista';
  if (strength >= 60 && direction <= -50) return 'bajista';
  if (strength <= 40 || (prevState === 'rango' && strength <= 48)) return 'rango';
  return 'transicion';
}

export function computeConfluence(
  state: RegimeState,
  strength: number,
  direction: number
): number | null {
  if (state === 'alcista') {
    return 0.6 * strength + 0.4 * Math.max(0, direction);
  }
  if (state === 'bajista') {
    return 0.6 * strength + 0.4 * Math.max(0, -direction);
  }
  if (state === 'rango') {
    return 100 - strength;
  }
  return null;
}

function readStandardCriterion(s: number): CriterionReading {
  if (s >= 0.6) return 'tendencia';
  if (s <= 0.35) return 'rango';
  return 'neutro';
}

function readEmaCriterion(s: number): CriterionReading {
  return s >= 0.5 ? 'tendencia' : 'rango';
}

export interface EngineOptions {
  confirmN?: number;
  tf?: Timeframe;
  jumpLambda?: number;
  /** Las velas empiezan en la primera que existe del instrumento (por defecto, sí). */
  fromListing?: boolean;
}

/**
 * Pure TypeScript causal classification engine over one block segment.
 * Expects ONLY closed candles (`confirm === true`) sorted ascending by `ts`.
 */
function classifySegment(
  rawCandles: readonly Candle[],
  options: EngineOptions = {}
): AnalysisSummary {
  const confirmN = options.confirmN ?? DEFAULT_CONFIRMATION;
  const closedCandles = rawCandles.filter((c) => c.confirm);
  const n = closedCandles.length;

  const closes = closedCandles.map((c) => c.c);
  const ema20 = computeEMA(closes, 20);
  const ema50 = computeEMA(closes, 50);
  const ema200 = computeEMA(closes, 200);
  const { tr, atr, plusDI, minusDI, adx } = computeWilderDmiAtr(closedCandles, 14);
  const chop = computeChoppiness(closedCandles, tr, 14);
  const er = computeEfficiencyRatio(closes, 20);

  const pivots = detectPivots(closedCandles);
  const highPivots = pivots.filter((p) => p.type === 'high');
  const lowPivots = pivots.filter((p) => p.type === 'low');

  const atrRatioSeries = closedCandles.map((c, idx) =>
    Number.isFinite(atr[idx]) && c.c > 0 ? atr[idx] / c.c : Number.NaN
  );

  const ema20Series: Array<{ ts: number; value: number }> = [];
  const ema50Series: Array<{ ts: number; value: number }> = [];
  const ema200Series: Array<{ ts: number; value: number }> = [];
  const adxSeries: Array<{ ts: number; value: number }> = [];

  for (let i = 0; i < n; i++) {
    const ts = closedCandles[i].ts;
    if (Number.isFinite(ema20[i])) ema20Series.push({ ts, value: ema20[i] });
    if (Number.isFinite(ema50[i])) ema50Series.push({ ts, value: ema50[i] });
    if (Number.isFinite(ema200[i])) ema200Series.push({ ts, value: ema200[i] });
    if (Number.isFinite(adx[i])) adxSeries.push({ ts, value: adx[i] });
  }

  if (n < MIN_CLOSED_CANDLES) {
    return {
      sufficient: false,
      closedCount: n,
      bars: [],
      latest: null,
      pivots,
      ema20Series,
      ema50Series,
      ema200Series,
      adxSeries,
      stateSeries: [],
      exhaustionIndices: [],
      exhaustionActive: false,
      jumpSeries: [],
      jumpLatest: null,
      hmmLatest: null,
      hmmSeries: [],
    };
  }

  const bars: BarAnalysis[] = [];
  const stateSeries: Array<{ ts: number; state: RegimeState }> = [];

  let currentState: RegimeState = 'transicion';
  let pendingCandidate: RegimeState | null = null;
  let pendingCount = 0;
  let stableBars = 0;

  for (let i = WARMUP_INDEX; i < n; i++) {
    const c = closedCandles[i];
    const e20 = ema20[i];
    const e50 = ema50[i];
    const e200 = ema200[i];
    const e50Prev10 = ema50[i - 10];
    const atrVal = atr[i];
    const adxVal = adx[i];
    const pdi = plusDI[i];
    const mdi = minusDI[i];
    const chopVal = chop[i];
    const erVal = er[i];

    const structure = computeStructureAt(i, c.c, atrVal, highPivots, lowPivots);

    const emaSlope =
      Number.isFinite(e50) && Number.isFinite(e50Prev10) && atrVal > 0
        ? (e50 - e50Prev10) / atrVal
        : 0;

    let emaDirection: -1 | 0 | 1 = 0;
    if (e20 - e50 > 0 && emaSlope > 0.5) {
      emaDirection = 1;
    } else if (-(e20 - e50) > 0 && -emaSlope > 0.5) {
      emaDirection = -1;
    }

    const sStructure = Math.abs(structure);
    const sAdx = clamp01((adxVal - 15) / 20);
    const sEma =
      emaDirection === 0
        ? 0
        : emaDirection * (e50 - e200) > 0
        ? 1
        : 0.5;
    const sChop = clamp01((61.8 - chopVal) / 23.6);
    const sEr = clamp01((erVal - 0.15) / 0.3);

    const strength =
      WEIGHTS.structure * sStructure +
      WEIGHTS.adx * sAdx +
      WEIGHTS.emas * sEma +
      WEIGHTS.choppiness * sChop +
      WEIGHTS.er * sEr;

    const diDiff = pdi - mdi;
    const diSign = diDiff > 0 ? 1 : diDiff < 0 ? -1 : 0;
    const direction =
      40 * structure +
      35 * emaDirection * (sEma === 1 ? 1 : 0.7) +
      25 * diSign * clamp01(Math.abs(diDiff) / 10);

    const prevState = currentState;
    const candidate = pickCandidateState(currentState, strength, direction);

    if (candidate === currentState) {
      pendingCandidate = null;
      pendingCount = 0;
      stableBars += 1;
    } else {
      if (candidate === pendingCandidate) {
        pendingCount += 1;
      } else {
        pendingCandidate = candidate;
        pendingCount = 1;
      }

      if (pendingCount >= confirmN) {
        currentState = candidate;
        pendingCandidate = null;
        pendingCount = 0;
        stableBars = 1;
      } else {
        stableBars += 1;
      }
    }

    const confluence = computeConfluence(currentState, strength, direction);
    const volatility = computeVolatilityAt(i, atrRatioSeries);
    const rangeBox = computeRangeBoxAt(i, c.c, highPivots, lowPivots);

    const criteria: CriterionDetail[] = [
      {
        key: 'structure',
        name: 'Estructura',
        rawValue: structure,
        displayValue: structure === 1 ? 'HH + HL (+1)' : structure === -1 ? 'LH + LL (−1)' : 'Mixta (0)',
        subscore: sStructure,
        weight: WEIGHTS.structure,
        contribution: WEIGHTS.structure * sStructure,
        reading: readStandardCriterion(sStructure),
      },
      {
        key: 'adx',
        name: 'ADX (14)',
        rawValue: adxVal,
        displayValue: Number.isFinite(adxVal) ? adxVal.toFixed(1) : '—',
        subscore: sAdx,
        weight: WEIGHTS.adx,
        contribution: WEIGHTS.adx * sAdx,
        reading: readStandardCriterion(sAdx),
      },
      {
        key: 'emas',
        name: 'EMAs 20/50/200',
        rawValue: emaDirection,
        displayValue:
          emaDirection === 0
            ? 'Sin dirección'
            : emaDirection === 1
            ? sEma === 1
              ? 'Alcista alineada'
              : 'Alcista parcial'
            : sEma === 1
            ? 'Bajista alineada'
            : 'Bajista parcial',
        subscore: sEma,
        weight: WEIGHTS.emas,
        contribution: WEIGHTS.emas * sEma,
        reading: readEmaCriterion(sEma),
      },
      {
        key: 'choppiness',
        name: 'Choppiness (14)',
        rawValue: chopVal,
        displayValue: Number.isFinite(chopVal) ? chopVal.toFixed(1) : '—',
        subscore: sChop,
        weight: WEIGHTS.choppiness,
        contribution: WEIGHTS.choppiness * sChop,
        reading: readStandardCriterion(sChop),
      },
      {
        key: 'er',
        name: 'Efficiency Ratio (20)',
        rawValue: erVal,
        displayValue: Number.isFinite(erVal) ? erVal.toFixed(2) : '—',
        subscore: sEr,
        weight: WEIGHTS.er,
        contribution: WEIGHTS.er * sEr,
        reading: readStandardCriterion(sEr),
      },
    ];

    const bar: BarAnalysis = {
      index: i,
      ts: c.ts,
      close: c.c,
      state: currentState,
      prevState,
      candidate,
      pendingCandidate,
      pendingCount,
      stableBars,
      strength,
      direction,
      confluence,
      indicators: {
        ema20: e20,
        ema50: e50,
        ema200: e200,
        atr: atrVal,
        plusDI: pdi,
        minusDI: mdi,
        adx: adxVal,
        choppiness: chopVal,
        er: erVal,
        structure,
        emaDirection,
        emaSlope,
      },
      criteria,
      volatility,
      rangeBox,
    };

    bars.push(bar);
    stateSeries.push({ ts: c.ts, state: currentState });
  }

  return {
    sufficient: true,
    closedCount: n,
    bars,
    latest: bars.length > 0 ? bars[bars.length - 1] : null,
    pivots,
    ema20Series,
    ema50Series,
    ema200Series,
    adxSeries,
    stateSeries,
    exhaustionIndices: [],
    exhaustionActive: false,
    jumpSeries: [],
    jumpLatest: null,
    hmmLatest: null,
    hmmSeries: [],
  };
}

export interface ClassifiedBlock {
  segment: BlockSegment;
  summary: AnalysisSummary;
}

export function classifyBlocks(
  closed: readonly Candle[],
  options: EngineOptions = {}
): ClassifiedBlock[] {
  return splitBlocks(closed, options.tf ?? '1H', options.fromListing ?? true).map(
    (segment) => ({ segment, summary: classifySegment(segment.candles, options) })
  );
}

/** Une los bloques: de cada uno solo se publican las velas que le pertenecen. */
export function mergeBlocks(
  closed: readonly Candle[],
  parts: readonly ClassifiedBlock[],
  options: EngineOptions = {}
): AnalysisSummary {
  const bars: BarAnalysis[] = [];
  const pivots: AnalysisSummary['pivots'] = [];
  const ema20Series: AnalysisSummary['ema20Series'] = [];
  const ema50Series: AnalysisSummary['ema50Series'] = [];
  const ema200Series: AnalysisSummary['ema200Series'] = [];
  const adxSeries: AnalysisSummary['adxSeries'] = [];

  parts.forEach(({ segment, summary }, n) => {
    const { offset, candles, from, to } = segment;
    for (const b of summary.bars) {
      if (b.index >= from && b.index < to) bars.push({ ...b, index: b.index + offset });
    }
    // El primer bloque nacido en la salida a cotización dibuja también su calentamiento
    const drawFrom = n === 0 && segment.fromListing ? 0 : from;
    const minTs = candles[drawFrom].ts;
    const maxTs = candles[to - 1].ts;
    const inRange = (x: { ts: number }) => x.ts >= minTs && x.ts <= maxTs;
    for (const p of summary.pivots) {
      if (inRange(p)) pivots.push({ ...p, index: p.index + offset });
    }
    ema20Series.push(...summary.ema20Series.filter(inRange));
    ema50Series.push(...summary.ema50Series.filter(inRange));
    ema200Series.push(...summary.ema200Series.filter(inRange));
    adxSeries.push(...summary.adxSeries.filter(inRange));
  });

  // Sin ninguna vela clasificada: se devuelven las series para poder pintar el gráfico
  if (bars.length === 0) {
    const raw = classifySegment(closed, options);
    return { ...raw, sufficient: false, bars: [], latest: null, stateSeries: [] };
  }

  return {
    sufficient: true,
    closedCount: closed.length,
    bars,
    latest: bars[bars.length - 1],
    pivots,
    ema20Series,
    ema50Series,
    ema200Series,
    adxSeries,
    stateSeries: bars.map((b) => ({ ts: b.ts, state: b.state })),
    exhaustionIndices: [],
    exhaustionActive: false,
    jumpSeries: [],
    jumpLatest: null,
    hmmLatest: null,
    hmmSeries: [],
  };
}

/**
 * Causal classification anchored to clock blocks: a given candle yields the same
 * result regardless of how much earlier history was loaded.
 */
export function runClassification(
  rawCandles: readonly Candle[],
  options: EngineOptions = {}
): AnalysisSummary {
  const closed = rawCandles.filter((c) => c.confirm);
  return mergeBlocks(closed, classifyBlocks(closed, options), options);
}
