import { DEFAULT_CONFIRMATION, DEFAULT_JUMP_LAMBDA } from '../config';
import { computeExhaustionIndices } from '../filters/exhaustion';
import { hmmFilter } from '../filters/hmm';
import { jumpStates } from '../filters/jump';
import type { AnalysisSummary, Candle, Timeframe } from '../types';
import { classifyBlocks, mergeBlocks } from './classify';

export interface AnalyzeOptions {
  confirmN?: number;
  tf?: Timeframe;
  jumpLambda?: number;
  includeHmm?: boolean;
  fromListing?: boolean;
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

  const closed = candles.filter((c) => c.confirm);
  const engineOptions = { confirmN, tf, jumpLambda, fromListing: options.fromListing };
  const parts = classifyBlocks(closed, engineOptions);
  const summary = mergeBlocks(closed, parts, engineOptions);
  if (!summary.sufficient || summary.bars.length === 0) {
    return summary;
  }

  // Los filtros arrancan en el mismo punto que el estado principal de cada bloque
  const exhaustionIndices: number[] = [];
  const jSeries: AnalysisSummary['jumpSeries'] = [];
  const hmmSeries: AnalysisSummary['hmmSeries'] = [];

  for (const { segment, summary: part } of parts) {
    const { offset, from, to } = segment;
    const inBlock = (index: number) => index >= from && index < to;

    for (const idx of computeExhaustionIndices(part.bars)) {
      if (inBlock(idx)) exhaustionIndices.push(idx + offset);
    }
    const jump = jumpStates(part.bars, jumpLambda);
    const hmm = includeHmm ? hmmFilter(segment.candles, part.bars, tf) : [];
    part.bars.forEach((bar, i) => {
      if (!inBlock(bar.index)) return;
      jSeries.push(jump[i]);
      if (includeHmm) hmmSeries.push(hmm[i]);
    });
  }

  const lastBarIndex = summary.bars[summary.bars.length - 1].index;
  const exhaustionActive =
    exhaustionIndices.length > 0 &&
    exhaustionIndices[exhaustionIndices.length - 1] === lastBarIndex;

  const jumpLatest = jSeries.length > 0 ? jSeries[jSeries.length - 1].state : null;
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
