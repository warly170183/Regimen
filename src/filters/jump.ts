import { DEFAULT_JUMP_LAMBDA } from '../config';
import type { BarAnalysis } from '../types';

export type JumpState = 'alcista' | 'bajista' | 'rango';

const JUMP_CENTERS: Array<{ state: JumpState; s: number; d: number }> = [
  { state: 'alcista', s: 0.85, d: 0.8 },
  { state: 'bajista', s: 0.85, d: -0.8 },
  { state: 'rango', s: 0.2, d: 0.0 },
];

/**
 * Penalización por salto (experimental):
 * Centros en (S/100, D/100): alcista (0.85, 0.8), bajista (0.85, -0.8), rango (0.2, 0).
 * Pérdida: 0.5 * distancia^2.
 * Programación dinámica estrictamente hacia delante (causal) con coste lambda por cambio.
 * No altera el estado principal.
 */
export function jumpStates(
  bars: readonly BarAnalysis[],
  lambda = DEFAULT_JUMP_LAMBDA
): Array<{ ts: number; state: JumpState }> {
  if (bars.length === 0) return [];

  let prevCosts = [0, 0, 0];
  const out: Array<{ ts: number; state: JumpState }> = [];

  for (let i = 0; i < bars.length; i++) {
    const sNorm = bars[i].strength / 100;
    const dNorm = bars[i].direction / 100;
    const nextCosts = [0, 0, 0];

    for (let k = 0; k < 3; k++) {
      const c = JUMP_CENTERS[k];
      const dx = sNorm - c.s;
      const dy = dNorm - c.d;
      const loss = 0.5 * (dx * dx + dy * dy);

      let bestPrev = Infinity;
      for (let j = 0; j < 3; j++) {
        const penalty = i === 0 ? 0 : j === k ? 0 : lambda;
        const cost = prevCosts[j] + penalty;
        if (cost < bestPrev) bestPrev = cost;
      }
      nextCosts[k] = bestPrev + loss;
    }

    prevCosts = nextCosts;

    let bestIdx = 0;
    if (nextCosts[1] < nextCosts[bestIdx]) bestIdx = 1;
    if (nextCosts[2] < nextCosts[bestIdx]) bestIdx = 2;

    out.push({ ts: bars[i].ts, state: JUMP_CENTERS[bestIdx].state });
  }

  return out;
}
