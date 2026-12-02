import { DEFAULT_JUMP_LAMBDA, OKX_CONFIG } from '../config';
import type {
  BarAnalysis,
  Candle,
  AnalysisSummary,
  ConfirmationReport,
  ExtraFilterRow,
  HorizonComparison,
  RegimeState,
  StateValidationGroup,
  Timeframe,
  ValidationReport,
} from '../types';
import { analyzeCandles, type AnalyzeOptions } from './analyze';

const HORIZONS: Array<5 | 10 | 20> = [5, 10, 20];

function mean(vals: readonly number[]): number {
  if (vals.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < vals.length; i++) sum += vals[i];
  return sum / vals.length;
}

function variance(vals: readonly number[], m: number): number {
  if (vals.length < 2) return 0;
  let sq = 0;
  for (let i = 0; i < vals.length; i++) {
    const d = vals[i] - m;
    sq += d * d;
  }
  return sq / (vals.length - 1);
}

function median(vals: readonly number[]): number {
  if (vals.length === 0) return 0;
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function compareHorizon(
  caseValues: readonly number[],
  baselineValues: readonly number[],
  horizon: 5 | 10 | 20,
  targetState: 'alcista' | 'bajista' | 'rango'
): HorizonComparison {
  const cases = caseValues.length;
  const mCase = mean(caseValues);
  const mBase = mean(baselineValues);
  const diff = mCase - mBase;

  if (cases < 30 || baselineValues.length === 0) {
    const vCase = variance(caseValues, mCase);
    const vBase = variance(baselineValues, mBase);
    const se =
      cases > 0 && baselineValues.length > 0
        ? Math.sqrt(vCase / cases + vBase / baselineValues.length)
        : 0;
    return {
      horizon,
      cases,
      meanAtr: mCase,
      baselineMeanAtr: mBase,
      diffAtr: diff,
      ci95Atr: 1.96 * se,
      verdict: 'Pocos casos',
    };
  }

  const vCase = variance(caseValues, mCase);
  const vBase = variance(baselineValues, mBase);
  const se = Math.sqrt(vCase / cases + vBase / baselineValues.length);
  const ci95 = 1.96 * se;

  let verdict: HorizonComparison['verdict'] = 'Sin diferencia';
  const excludesZeroPositive = diff - ci95 > 0;
  const excludesZeroNegative = diff + ci95 < 0;

  if (targetState === 'rango') {
    // In range, smaller absolute movement is better, larger is worse.
    if (excludesZeroNegative) verdict = 'Mejor';
    else if (excludesZeroPositive) verdict = 'Peor';
  } else {
    if (excludesZeroPositive) verdict = 'Mejor';
    else if (excludesZeroNegative) verdict = 'Peor';
  }

  return {
    horizon,
    cases,
    meanAtr: mCase,
    baselineMeanAtr: mBase,
    diffAtr: diff,
    ci95Atr: ci95,
    verdict,
  };
}

function measureForwardAtr(
  bars: readonly BarAnalysis[],
  closedCandles: readonly Candle[],
  barIdx: number,
  horizon: number,
  targetState: 'alcista' | 'bajista' | 'rango'
): number | null {
  const b0 = bars[barIdx];
  const c0Idx = b0.index;
  const cHIdx = c0Idx + horizon;
  if (cHIdx >= closedCandles.length) return null;
  const atr0 = b0.indicators.atr;
  if (!Number.isFinite(atr0) || atr0 <= 0) return null;

  const close0 = closedCandles[c0Idx].c;
  const closeH = closedCandles[cHIdx].c;

  if (targetState === 'alcista') return (closeH - close0) / atr0;
  if (targetState === 'bajista') return (close0 - closeH) / atr0;
  return Math.abs(closeH - close0) / atr0;
}

function evaluateConfirmation(
  closedCandles: readonly Candle[],
  confirmN: number,
  options: AnalyzeOptions
): { report: ConfirmationReport; bars: BarAnalysis[]; analysis: AnalysisSummary } {
  const analysis = analyzeCandles(closedCandles, { ...options, confirmN });
  // Se miden como máximo las últimas 3000 velas clasificadas
  const bars = analysis.bars.slice(-OKX_CONFIG.VALIDATION_TARGET_CANDLES);
  const totalBars = bars.length;

  const counts: Record<RegimeState, number> = {
    alcista: 0,
    bajista: 0,
    rango: 0,
    transicion: 0,
  };
  const segCounts: Record<RegimeState, number> = {
    alcista: 0,
    bajista: 0,
    rango: 0,
    transicion: 0,
  };

  let changes = 0;
  const changeIndices: Record<'alcista' | 'bajista' | 'rango', number[]> = {
    alcista: [],
    bajista: [],
    rango: [],
  };

  for (let i = 0; i < totalBars; i++) {
    const st = bars[i].state;
    counts[st] += 1;
    if (i === 0) {
      segCounts[st] += 1;
    } else if (bars[i].state !== bars[i - 1].state) {
      changes += 1;
      segCounts[st] += 1;
      if (st === 'alcista' || st === 'bajista' || st === 'rango') {
        changeIndices[st].push(i);
      }
    }
  }

  const distribution: Record<RegimeState, number> = {
    alcista: totalBars > 0 ? (100 * counts.alcista) / totalBars : 0,
    bajista: totalBars > 0 ? (100 * counts.bajista) / totalBars : 0,
    rango: totalBars > 0 ? (100 * counts.rango) / totalBars : 0,
    transicion: totalBars > 0 ? (100 * counts.transicion) / totalBars : 0,
  };

  const avgDuration: Record<RegimeState, number> = {
    alcista: segCounts.alcista > 0 ? counts.alcista / segCounts.alcista : 0,
    bajista: segCounts.bajista > 0 ? counts.bajista / segCounts.bajista : 0,
    rango: segCounts.rango > 0 ? counts.rango / segCounts.rango : 0,
    transicion: segCounts.transicion > 0 ? counts.transicion / segCounts.transicion : 0,
  };

  const changesPer100 = totalBars > 0 ? (100 * changes) / totalBars : 0;

  const groups: StateValidationGroup[] = (['alcista', 'bajista', 'rango'] as const).map(
    (targetState) => {
      const horizons: HorizonComparison[] = HORIZONS.map((h) => {
        const baselineValues: number[] = [];
        for (let i = 0; i < totalBars; i++) {
          const val = measureForwardAtr(bars, closedCandles, i, h, targetState);
          if (val !== null) baselineValues.push(val);
        }

        const caseValues: number[] = [];
        for (const barIdx of changeIndices[targetState]) {
          const val = measureForwardAtr(bars, closedCandles, barIdx, h, targetState);
          if (val !== null) caseValues.push(val);
        }

        return compareHorizon(caseValues, baselineValues, h, targetState);
      });

      let delayBarsMedian: number | undefined;
      let delayAtrMedian: number | undefined;

      if (targetState === 'alcista' || targetState === 'bajista') {
        const delayBarsList: number[] = [];
        const delayAtrList: number[] = [];

        for (const barIdx of changeIndices[targetState]) {
          const b0 = bars[barIdx];
          const c0Idx = b0.index;
          const atr0 = b0.indicators.atr;
          const lookbackStart = Math.max(0, c0Idx - 49);

          let extremeIdx = c0Idx;
          let extremePrice =
            targetState === 'alcista' ? closedCandles[c0Idx].l : closedCandles[c0Idx].h;

          for (let j = lookbackStart; j <= c0Idx; j++) {
            if (targetState === 'alcista') {
              if (closedCandles[j].l <= extremePrice) {
                extremePrice = closedCandles[j].l;
                extremeIdx = j;
              }
            } else {
              if (closedCandles[j].h >= extremePrice) {
                extremePrice = closedCandles[j].h;
                extremeIdx = j;
              }
            }
          }

          delayBarsList.push(c0Idx - extremeIdx);
          if (Number.isFinite(atr0) && atr0 > 0) {
            const dist =
              targetState === 'alcista'
                ? (closedCandles[c0Idx].c - extremePrice) / atr0
                : (extremePrice - closedCandles[c0Idx].c) / atr0;
            delayAtrList.push(dist);
          }
        }

        delayBarsMedian = median(delayBarsList);
        delayAtrMedian = median(delayAtrList);
      }

      return {
        state: targetState,
        horizons,
        delayBarsMedian,
        delayAtrMedian,
      };
    }
  );

  return {
    report: {
      confirmN,
      totalBars,
      distribution,
      avgDuration,
      changesPer100,
      groups,
    },
    bars,
    analysis,
  };
}

function validateExtras(
  closedCandles: readonly Candle[],
  bars: readonly BarAnalysis[],
  analysis: AnalysisSummary,
  jumpLambda: number
): ExtraFilterRow[] {
  if (bars.length === 0) return [];

  const baselines: Record<'alcista' | 'bajista' | 'rango', Record<5 | 10 | 20, number[]>> = {
    alcista: { 5: [], 10: [], 20: [] },
    bajista: { 5: [], 10: [], 20: [] },
    rango: { 5: [], 10: [], 20: [] },
  };

  for (const st of ['alcista', 'bajista', 'rango'] as const) {
    for (const h of HORIZONS) {
      for (let i = 0; i < bars.length; i++) {
        const v = measureForwardAtr(bars, closedCandles, i, h, st);
        if (v !== null) baselines[st][h].push(v);
      }
    }
  }

  const evalIndices = (
    id: string,
    label: string,
    targetState: 'alcista' | 'bajista' | 'rango',
    indices: number[]
  ): ExtraFilterRow => ({
    id,
    label,
    targetState,
    horizons: HORIZONS.map((h) => {
      const vals: number[] = [];
      for (const idx of indices) {
        const v = measureForwardAtr(bars, closedCandles, idx, h, targetState);
        if (v !== null) vals.push(v);
      }
      return compareHorizon(vals, baselines[targetState][h], h, targetState);
    }),
  });

  // 1. Exhaustion (new onset bars or active bars)
  const exhSet = new Set(analysis.exhaustionIndices);
  const exhBull: number[] = [];
  const exhBear: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const isExh = exhSet.has(bars[i].index);
    const prevIsExh = i > 0 && exhSet.has(bars[i - 1].index);
    if (isExh && !prevIsExh) {
      if (bars[i].state === 'alcista') exhBull.push(i);
      if (bars[i].state === 'bajista') exhBear.push(i);
    }
  }

  // 2. HMM coincide / discrepa on regime transitions
  const hmmRes = analysis.hmmSeries.slice(-bars.length);
  const hmmCoincideBull: number[] = [];
  const hmmDiscrepaBull: number[] = [];
  const hmmCoincideBear: number[] = [];
  const hmmDiscrepaBear: number[] = [];
  const hmmCoincideRange: number[] = [];
  const hmmDiscrepaRange: number[] = [];

  for (let i = 1; i < bars.length; i++) {
    const st = bars[i].state;
    if (st === bars[i - 1].state) continue;
    const h = hmmRes[i];
    if (!h) continue;
    if (st === 'alcista') {
      if (h.comparison === 'coincide') hmmCoincideBull.push(i);
      else if (h.comparison === 'discrepa') hmmDiscrepaBull.push(i);
    } else if (st === 'bajista') {
      if (h.comparison === 'coincide') hmmCoincideBear.push(i);
      else if (h.comparison === 'discrepa') hmmDiscrepaBear.push(i);
    } else if (st === 'rango') {
      if (h.comparison === 'coincide') hmmCoincideRange.push(i);
      else if (h.comparison === 'discrepa') hmmDiscrepaRange.push(i);
    }
  }

  // 3. Jump penalty (experimental) state changes
  const jSeries = analysis.jumpSeries.slice(-bars.length);
  const jumpBull: number[] = [];
  const jumpBear: number[] = [];
  const jumpRange: number[] = [];
  for (let i = 1; i < jSeries.length; i++) {
    if (jSeries[i].state === jSeries[i - 1].state) continue;
    if (jSeries[i].state === 'alcista') jumpBull.push(i);
    else if (jSeries[i].state === 'bajista') jumpBear.push(i);
    else jumpRange.push(i);
  }

  return [
    evalIndices('exh_bull', 'Agotamiento, alcista', 'alcista', exhBull),
    evalIndices('exh_bear', 'Agotamiento, bajista', 'bajista', exhBear),
    evalIndices('hmm_c_bull', 'HMM coincide, alcista', 'alcista', hmmCoincideBull),
    evalIndices('hmm_d_bull', 'HMM discrepa, alcista', 'alcista', hmmDiscrepaBull),
    evalIndices('hmm_c_bear', 'HMM coincide, bajista', 'bajista', hmmCoincideBear),
    evalIndices('hmm_d_bear', 'HMM discrepa, bajista', 'bajista', hmmDiscrepaBear),
    evalIndices('hmm_c_range', 'HMM coincide, rango', 'rango', hmmCoincideRange),
    evalIndices('hmm_d_range', 'HMM discrepa, rango', 'rango', hmmDiscrepaRange),
    evalIndices(
      'jump_bull',
      `Salto ${jumpLambda.toFixed(2).replace('.', ',')} (exp.), alcista`,
      'alcista',
      jumpBull
    ),
    evalIndices(
      'jump_bear',
      `Salto ${jumpLambda.toFixed(2).replace('.', ',')} (exp.), bajista`,
      'bajista',
      jumpBear
    ),
    evalIndices(
      'jump_range',
      `Salto ${jumpLambda.toFixed(2).replace('.', ',')} (exp.), rango`,
      'rango',
      jumpRange
    ),
  ];
}

/**
 * Runs complete validation report (confirmation 3, confirmation 5, and extra filters)
 * on up to 3000 classified candles.
 */
export function validate(
  candles: readonly Candle[],
  instId: string,
  tf: Timeframe,
  jumpLambda = DEFAULT_JUMP_LAMBDA,
  fromListing = true
): ValidationReport {
  const closed = candles.filter((c) => c.confirm);
  const base = { tf, jumpLambda, fromListing };
  const c3 = evaluateConfirmation(closed, 3, { ...base, includeHmm: true });
  const c5 = evaluateConfirmation(closed, 5, { ...base, includeHmm: false });
  const extras = validateExtras(closed, c3.bars, c3.analysis, jumpLambda);

  return {
    instId,
    tf,
    closedCount: c3.bars.length,
    conf3: c3.report,
    conf5: c5.report,
    extras,
  };
}
