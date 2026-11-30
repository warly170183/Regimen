import { TIMEFRAME_MAP } from '../config';
import type { BarAnalysis, Candle, HmmResult, RegimeState, Timeframe } from '../types';

export interface HmmFeaturePoint {
  index: number;
  ts: number;
  meanRet10: number;
  logStd20: number;
}

export interface HmmModel {
  anchorTs: number;
  pi: [number, number, number];
  trans: [
    [number, number, number],
    [number, number, number],
    [number, number, number]
  ];
  means: [[number, number], [number, number], [number, number]];
  vars: [[number, number], [number, number], [number, number]];
  labels: ['alcista' | 'bajista' | 'rango', 'alcista' | 'bajista' | 'rango', 'alcista' | 'bajista' | 'rango'];
  windowStd: number;
}

const LOG_STD_EPS = 1e-8;
const VAR_FLOOR = 1e-6;

/**
 * Extracts causal HMM features per candle:
 * - mean of last 10 log returns
 * - log of std dev of last 20 log returns
 */
export function hmmFeatures(candles: readonly Candle[]): Array<HmmFeaturePoint | null> {
  const n = candles.length;
  const out = new Array<HmmFeaturePoint | null>(n).fill(null);
  if (n < 21) return out;

  const logRets = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    const prev = candles[i - 1].c;
    const cur = candles[i].c;
    logRets[i] = prev > 0 && cur > 0 ? Math.log(cur / prev) : 0;
  }

  for (let i = 20; i < n; i++) {
    let sum10 = 0;
    for (let j = i - 9; j <= i; j++) {
      sum10 += logRets[j];
    }
    const meanRet10 = sum10 / 10;

    let sum20 = 0;
    for (let j = i - 19; j <= i; j++) {
      sum20 += logRets[j];
    }
    const mean20 = sum20 / 20;
    let sq20 = 0;
    for (let j = i - 19; j <= i; j++) {
      const diff = logRets[j] - mean20;
      sq20 += diff * diff;
    }
    const std20 = Math.sqrt(sq20 / 20);
    out[i] = {
      index: i,
      ts: candles[i].ts,
      meanRet10,
      logStd20: Math.log(std20 + LOG_STD_EPS),
    };
  }

  return out;
}

function gaussianDiagPdf(
  x0: number,
  x1: number,
  m0: number,
  m1: number,
  v0: number,
  v1: number
): number {
  const safeV0 = Math.max(VAR_FLOOR, v0);
  const safeV1 = Math.max(VAR_FLOOR, v1);
  const d0 = x0 - m0;
  const d1 = x1 - m1;
  const exponent = -0.5 * ((d0 * d0) / safeV0 + (d1 * d1) / safeV1);
  const norm = 1 / (2 * Math.PI * Math.sqrt(safeV0 * safeV1));
  return Math.max(1e-300, norm * Math.exp(Math.max(-600, exponent)));
}

/**
 * Deterministic 3-state diagonal Gaussian HMM fit via EM (up to 40 iterations)
 * on the provided window (minimum 200 feature points, up to 400).
 */
export function hmmFit(windowFeatures: readonly HmmFeaturePoint[], anchorTs: number): HmmModel | null {
  const T = windowFeatures.length;
  if (T < 200) return null;

  // Deterministic initialization using global mean and std of features
  let meanR = 0;
  let meanV = 0;
  for (let t = 0; t < T; t++) {
    meanR += windowFeatures[t].meanRet10;
    meanV += windowFeatures[t].logStd20;
  }
  meanR /= T;
  meanV /= T;

  let varR = 0;
  let varV = 0;
  for (let t = 0; t < T; t++) {
    const dr = windowFeatures[t].meanRet10 - meanR;
    const dv = windowFeatures[t].logStd20 - meanV;
    varR += dr * dr;
    varV += dv * dv;
  }
  varR = Math.max(VAR_FLOOR, varR / T);
  varV = Math.max(VAR_FLOOR, varV / T);
  const stdR = Math.sqrt(varR);

  let pi: [number, number, number] = [1 / 3, 1 / 3, 1 / 3];
  let trans: [
    [number, number, number],
    [number, number, number],
    [number, number, number]
  ] = [
    [0.9, 0.05, 0.05],
    [0.05, 0.9, 0.05],
    [0.05, 0.05, 0.9],
  ];
  let means: [[number, number], [number, number], [number, number]] = [
    [meanR - stdR, meanV],
    [meanR, meanV - 0.15 * Math.sqrt(varV)],
    [meanR + stdR, meanV],
  ];
  let vars: [[number, number], [number, number], [number, number]] = [
    [varR, varV],
    [varR, varV],
    [varR, varV],
  ];

  const alpha = Array.from({ length: T }, () => [0, 0, 0]);
  const scale = new Array<number>(T).fill(1);
  const beta = Array.from({ length: T }, () => [0, 0, 0]);
  const emit = Array.from({ length: T }, () => [0, 0, 0]);
  const gamma = Array.from({ length: T }, () => [0, 0, 0]);

  let prevLogLik = -Infinity;

  for (let iter = 0; iter < 40; iter++) {
    // Emission probabilities
    for (let t = 0; t < T; t++) {
      const f = windowFeatures[t];
      for (let k = 0; k < 3; k++) {
        emit[t][k] = gaussianDiagPdf(
          f.meanRet10,
          f.logStd20,
          means[k][0],
          means[k][1],
          vars[k][0],
          vars[k][1]
        );
      }
    }

    // Forward pass (scaled)
    let c0 = 0;
    for (let k = 0; k < 3; k++) {
      alpha[0][k] = pi[k] * emit[0][k];
      c0 += alpha[0][k];
    }
    c0 = c0 > 0 ? c0 : 1e-300;
    scale[0] = c0;
    for (let k = 0; k < 3; k++) alpha[0][k] /= c0;

    let logLik = Math.log(c0);
    for (let t = 1; t < T; t++) {
      let ct = 0;
      for (let k = 0; k < 3; k++) {
        let sum = 0;
        for (let j = 0; j < 3; j++) {
          sum += alpha[t - 1][j] * trans[j][k];
        }
        alpha[t][k] = sum * emit[t][k];
        ct += alpha[t][k];
      }
      ct = ct > 0 ? ct : 1e-300;
      scale[t] = ct;
      for (let k = 0; k < 3; k++) alpha[t][k] /= ct;
      logLik += Math.log(ct);
    }

    // Backward pass (only inside training window ending at anchor!)
    for (let k = 0; k < 3; k++) beta[T - 1][k] = 1;
    for (let t = T - 2; t >= 0; t--) {
      for (let j = 0; j < 3; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) {
          sum += trans[j][k] * emit[t + 1][k] * beta[t + 1][k];
        }
        beta[t][j] = sum / scale[t + 1];
      }
    }

    // Gamma & Xi accumulation
    const xiSum = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const gammaSum = [0, 0, 0];
    const gammaSumExLast = [0, 0, 0];

    for (let t = 0; t < T; t++) {
      let gNorm = 0;
      for (let k = 0; k < 3; k++) {
        gamma[t][k] = alpha[t][k] * beta[t][k];
        gNorm += gamma[t][k];
      }
      gNorm = gNorm > 0 ? gNorm : 1e-300;
      for (let k = 0; k < 3; k++) {
        gamma[t][k] /= gNorm;
        gammaSum[k] += gamma[t][k];
        if (t < T - 1) gammaSumExLast[k] += gamma[t][k];
      }
    }

    for (let t = 0; t < T - 1; t++) {
      let xiNorm = 0;
      const tmp = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];
      for (let j = 0; j < 3; j++) {
        for (let k = 0; k < 3; k++) {
          const val = alpha[t][j] * trans[j][k] * emit[t + 1][k] * beta[t + 1][k];
          tmp[j][k] = val;
          xiNorm += val;
        }
      }
      xiNorm = xiNorm > 0 ? xiNorm : 1e-300;
      for (let j = 0; j < 3; j++) {
        for (let k = 0; k < 3; k++) {
          xiSum[j][k] += tmp[j][k] / xiNorm;
        }
      }
    }

    // M-step
    pi = [
      Math.max(1e-4, gamma[0][0]),
      Math.max(1e-4, gamma[0][1]),
      Math.max(1e-4, gamma[0][2]),
    ];
    const piSum = pi[0] + pi[1] + pi[2];
    pi = [pi[0] / piSum, pi[1] / piSum, pi[2] / piSum];

    const nextTrans: [
      [number, number, number],
      [number, number, number],
      [number, number, number]
    ] = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    for (let j = 0; j < 3; j++) {
      const denom = Math.max(1e-6, gammaSumExLast[j]);
      let rowSum = 0;
      for (let k = 0; k < 3; k++) {
        nextTrans[j][k] = Math.max(1e-4, xiSum[j][k] / denom);
        rowSum += nextTrans[j][k];
      }
      for (let k = 0; k < 3; k++) nextTrans[j][k] /= rowSum;
    }
    trans = nextTrans;

    const nextMeans: [[number, number], [number, number], [number, number]] = [
      [0, 0],
      [0, 0],
      [0, 0],
    ];
    const nextVars: [[number, number], [number, number], [number, number]] = [
      [0, 0],
      [0, 0],
      [0, 0],
    ];

    for (let k = 0; k < 3; k++) {
      const denom = Math.max(1e-6, gammaSum[k]);
      let m0 = 0;
      let m1 = 0;
      for (let t = 0; t < T; t++) {
        m0 += gamma[t][k] * windowFeatures[t].meanRet10;
        m1 += gamma[t][k] * windowFeatures[t].logStd20;
      }
      m0 /= denom;
      m1 /= denom;
      nextMeans[k] = [m0, m1];

      let v0 = 0;
      let v1 = 0;
      for (let t = 0; t < T; t++) {
        const d0 = windowFeatures[t].meanRet10 - m0;
        const d1 = windowFeatures[t].logStd20 - m1;
        v0 += gamma[t][k] * d0 * d0;
        v1 += gamma[t][k] * d1 * d1;
      }
      nextVars[k] = [
        Math.max(VAR_FLOOR, v0 / denom),
        Math.max(VAR_FLOOR, v1 / denom),
      ];
    }
    means = nextMeans;
    vars = nextVars;

    if (Math.abs(logLik - prevLogLik) < 1e-4) break;
    prevLogLik = logLik;
  }

  const threshold = 0.5 * stdR;
  const labels = means.map((m) => {
    if (m[0] > threshold) return 'alcista';
    if (m[0] < -threshold) return 'bajista';
    return 'rango';
  }) as ['alcista' | 'bajista' | 'rango', 'alcista' | 'bajista' | 'rango', 'alcista' | 'bajista' | 'rango'];

  return {
    anchorTs,
    pi,
    trans,
    means,
    vars,
    labels,
    windowStd: stdR,
  };
}

export function formatHmmProb(prob: number): string {
  const pct = prob * 100;
  if (pct > 99) return '>99 %';
  return `${Math.round(pct)} %`;
}

export function compareHmmToState(
  hmmLabel: 'alcista' | 'bajista' | 'rango',
  engineState: RegimeState
): 'coincide' | 'discrepa' | null {
  if (engineState === 'transicion') return null;
  return hmmLabel === engineState ? 'coincide' : 'discrepa';
}

/**
 * Causal HMM filter aligned to bars[]:
 * - Anchors on closed candles whose clock index Math.floor(ts / tfMs) is a multiple of 50.
 * - Trains strictly on up to 400 candles ending at the anchor (min 200 feature points).
 * - Computes FILTERED forward probabilities only (never smoothed).
 * - Returns array parallel to `bars` so cutting future candles never changes past results
 *   (when anchored on the same historical clock-index anchors).
 */
export function hmmFilter(
  candles: readonly Candle[],
  bars: readonly BarAnalysis[],
  tf: Timeframe
): Array<HmmResult | null> {
  const closed = candles.filter((c) => c.confirm);
  const tfMs = TIMEFRAME_MAP[tf].durationMs;
  const features = hmmFeatures(closed);
  const results = new Array<HmmResult | null>(bars.length).fill(null);

  if (bars.length === 0) return results;

  // Map candle index -> bar index
  const barIdxByCandleIdx = new Map<number, number>();
  for (let b = 0; b < bars.length; b++) {
    barIdxByCandleIdx.set(bars[b].index, b);
  }

  let activeModel: HmmModel | null = null;
  let filteredProb: [number, number, number] = [1 / 3, 1 / 3, 1 / 3];

  for (let i = 0; i < closed.length; i++) {
    const f = features[i];
    if (!f) continue;

    const clockIdx = Math.floor(closed[i].ts / tfMs);
    if (clockIdx % 50 === 0) {
      // Collect up to 400 candles ending at `i` (inclusive)
      const startCandle = Math.max(0, i - 399);
      const windowFeats: HmmFeaturePoint[] = [];
      for (let j = startCandle; j <= i; j++) {
        const fj = features[j];
        if (fj) windowFeats.push(fj);
      }
      if (windowFeats.length >= 200) {
        const fitted = hmmFit(windowFeats, closed[i].ts);
        if (fitted) {
          activeModel = fitted;
          // Initialize forward filter up to anchor using ONLY the causal training window
          let p: [number, number, number] = [...fitted.pi];
          for (let t = 0; t < windowFeats.length; t++) {
            const ft = windowFeats[t];
            const pred: [number, number, number] =
              t === 0
                ? [...fitted.pi]
                : [
                    p[0] * fitted.trans[0][0] + p[1] * fitted.trans[1][0] + p[2] * fitted.trans[2][0],
                    p[0] * fitted.trans[0][1] + p[1] * fitted.trans[1][1] + p[2] * fitted.trans[2][1],
                    p[0] * fitted.trans[0][2] + p[1] * fitted.trans[1][2] + p[2] * fitted.trans[2][2],
                  ];
            const post: [number, number, number] = [0, 0, 0];
            let sum = 0;
            for (let k = 0; k < 3; k++) {
              const e = gaussianDiagPdf(
                ft.meanRet10,
                ft.logStd20,
                fitted.means[k][0],
                fitted.means[k][1],
                fitted.vars[k][0],
                fitted.vars[k][1]
              );
              post[k] = pred[k] * e;
              sum += post[k];
            }
            sum = sum > 0 ? sum : 1e-300;
            p = [post[0] / sum, post[1] / sum, post[2] / sum];
          }
          filteredProb = p;
        }
      }
    } else if (activeModel) {
      // Single forward filtering step
      const pred: [number, number, number] = [
        filteredProb[0] * activeModel.trans[0][0] +
          filteredProb[1] * activeModel.trans[1][0] +
          filteredProb[2] * activeModel.trans[2][0],
        filteredProb[0] * activeModel.trans[0][1] +
          filteredProb[1] * activeModel.trans[1][1] +
          filteredProb[2] * activeModel.trans[2][1],
        filteredProb[0] * activeModel.trans[0][2] +
          filteredProb[1] * activeModel.trans[1][2] +
          filteredProb[2] * activeModel.trans[2][2],
      ];
      const post: [number, number, number] = [0, 0, 0];
      let sum = 0;
      for (let k = 0; k < 3; k++) {
        const e = gaussianDiagPdf(
          f.meanRet10,
          f.logStd20,
          activeModel.means[k][0],
          activeModel.means[k][1],
          activeModel.vars[k][0],
          activeModel.vars[k][1]
        );
        post[k] = pred[k] * e;
        sum += post[k];
      }
      sum = sum > 0 ? sum : 1e-300;
      filteredProb = [post[0] / sum, post[1] / sum, post[2] / sum];
    }

    const barIdx = barIdxByCandleIdx.get(i);
    if (barIdx !== undefined && activeModel) {
      let bestK = 0;
      if (filteredProb[1] > filteredProb[bestK]) bestK = 1;
      if (filteredProb[2] > filteredProb[bestK]) bestK = 2;

      const label = activeModel.labels[bestK];
      const prob = filteredProb[bestK];
      results[barIdx] = {
        stateIndex: bestK,
        label,
        probability: prob,
        displayProbability: formatHmmProb(prob),
        comparison: compareHmmToState(label, bars[barIdx].state),
        anchorTs: activeModel.anchorTs,
      };
    }
  }

  return results;
}
