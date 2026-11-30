import { DEFAULT_CONFIRMATION, DEFAULT_JUMP_LAMBDA } from '../config';
import { computeExhaustionIndices } from '../filters/exhaustion';
import { hmmFilter } from '../filters/hmm';
import { jumpStates } from '../filters/jump';
import type { AnalysisSummary, Candle, Timeframe } from '../types';
import { runClassification } from './classify';

export interface AnalyzeOptions {
  confirmN?: number;
  tf?: Timeframe;
  jumpLambda?: number;
  includeHmm?: boolean;
}

/**
 * Full pure TypeScript analysis pipeline over closed candles:
 * Core engine classification + optional causal filters (exhaustion, jump, HMM).
 * None of the filters alter the core state.
 */
export function analyzeCandles(
  candles: readonly Candle[],
  options: AnalyzeOptions = {}
): AnalysisSummary {
  const confirmN = options.confirmN ?? DEFAULT_CONFIRMATION;
  const tf = options.tf ?? '1H';
  const jumpLambda = options.jumpLambda ?? DEFAULT_JUMP_LAMBDA;
  const includeHmm = options.includeHmm ?? true;

  const summary = runClassification(candles, { confirmN, tf, jumpLambda });
  if (!summary.sufficient || summary.bars.length === 0) {
    return summary;
  }

  const exhaustionIndices = computeExhaustionIndices(summary.bars);
  const lastBarIndex = summary.bars[summary.bars.length - 1].index;
  const exhaustionActive =
    exhaustionIndices.length > 0 &&
    exhaustionIndices[exhaustionIndices.length - 1] === lastBarIndex;

  const jSeries = jumpStates(summary.bars, jumpLambda);
  const jumpLatest = jSeries.length > 0 ? jSeries[jSeries.length - 1].state : null;

  const hmmSeries = includeHmm ? hmmFilter(candles, summary.bars, tf) : [];
  const hmmLatest = hmmSeries.length > 0 ? hmmSeries[hmmSeries.length - 1] : null;

  return {
    ...summary,
    exhaustionIndices,
    exhaustionActive,
    jumpSeries: jSeries,
    jumpLatest,
    hmmLatest,
    hmmSeries,
  };
}
