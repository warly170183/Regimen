import { analyzeCandles } from '../engine/analyze';
import { generateDemoCandles } from '../engine/demo';
import {
  fetchSwapInstruments,
  fetchSwapTickers,
  loadCandles,
  NetworkFailureError,
  type CandleHistory,
} from '../okx/rest';
import { blockAnchorTs, blockOf } from '../engine/blocks';
import type { RadarItem, Timeframe } from '../types';

export interface RadarUniverseEntry {
  instId: string;
  symbol: string;
  category: 'cripto' | 'otro';
  vol24hUsd: number;
  lastPrice: number;
}

const DEMO_UNIVERSE: RadarUniverseEntry[] = [
  { instId: 'BTC-USDT-SWAP', symbol: 'BTC', category: 'cripto', vol24hUsd: 9_800_000_000, lastPrice: 94500 },
  { instId: 'ETH-USDT-SWAP', symbol: 'ETH', category: 'cripto', vol24hUsd: 5_200_000_000, lastPrice: 3320 },
  { instId: 'SOL-USDT-SWAP', symbol: 'SOL', category: 'cripto', vol24hUsd: 2_900_000_000, lastPrice: 218 },
  { instId: 'XRP-USDT-SWAP', symbol: 'XRP', category: 'cripto', vol24hUsd: 1_850_000_000, lastPrice: 1.48 },
  { instId: 'SUI-USDT-SWAP', symbol: 'SUI', category: 'cripto', vol24hUsd: 920_000_000, lastPrice: 3.45 },
  { instId: 'DOGE-USDT-SWAP', symbol: 'DOGE', category: 'cripto', vol24hUsd: 880_000_000, lastPrice: 0.38 },
  { instId: 'ADA-USDT-SWAP', symbol: 'ADA', category: 'cripto', vol24hUsd: 640_000_000, lastPrice: 0.96 },
  { instId: 'AVAX-USDT-SWAP', symbol: 'AVAX', category: 'cripto', vol24hUsd: 530_000_000, lastPrice: 42.1 },
  { instId: 'LINK-USDT-SWAP', symbol: 'LINK', category: 'cripto', vol24hUsd: 490_000_000, lastPrice: 18.4 },
  { instId: 'TON-USDT-SWAP', symbol: 'TON', category: 'cripto', vol24hUsd: 410_000_000, lastPrice: 6.1 },
  { instId: 'DOT-USDT-SWAP', symbol: 'DOT', category: 'cripto', vol24hUsd: 320_000_000, lastPrice: 8.2 },
  { instId: 'NEAR-USDT-SWAP', symbol: 'NEAR', category: 'cripto', vol24hUsd: 300_000_000, lastPrice: 6.7 },
  { instId: 'ARB-USDT-SWAP', symbol: 'ARB', category: 'cripto', vol24hUsd: 260_000_000, lastPrice: 0.94 },
  { instId: 'OP-USDT-SWAP', symbol: 'OP', category: 'cripto', vol24hUsd: 220_000_000, lastPrice: 2.15 },
  { instId: 'LTC-USDT-SWAP', symbol: 'LTC', category: 'cripto', vol24hUsd: 210_000_000, lastPrice: 98.4 },
  { instId: 'AAVE-USDT-SWAP', symbol: 'AAVE', category: 'cripto', vol24hUsd: 195_000_000, lastPrice: 215.0 },
  { instId: 'UNI-USDT-SWAP', symbol: 'UNI', category: 'cripto', vol24hUsd: 175_000_000, lastPrice: 11.8 },
  { instId: 'APT-USDT-SWAP', symbol: 'APT', category: 'cripto', vol24hUsd: 165_000_000, lastPrice: 12.1 },
  { instId: 'INJ-USDT-SWAP', symbol: 'INJ', category: 'cripto', vol24hUsd: 150_000_000, lastPrice: 28.4 },
  { instId: 'XAU-USDT-SWAP', symbol: 'XAU', category: 'otro', vol24hUsd: 140_000_000, lastPrice: 2650 },
];

export async function loadRadarUniverse(
  includeNonCrypto: boolean,
  isDemo: boolean,
  signal?: AbortSignal
): Promise<{ universe: RadarUniverseEntry[]; usedDemo: boolean }> {
  if (isDemo) {
    const filtered = includeNonCrypto
      ? DEMO_UNIVERSE
      : DEMO_UNIVERSE.filter((u) => u.category === 'cripto');
    return { universe: filtered, usedDemo: true };
  }

  try {
    const [tickers, instruments] = await Promise.all([
      fetchSwapTickers(signal),
      fetchSwapInstruments(signal),
    ]);

    const catByInst = new Map<string, { category: 'cripto' | 'otro'; ctVal: number }>();
    for (const inst of instruments) {
      if (!inst.instId.endsWith('-USDT-SWAP')) continue;
      if (inst.state && inst.state !== 'live') continue;
      // instCategory = "1" is crypto in OKX
      const category = inst.instCategory === '1' || !inst.instCategory ? 'cripto' : 'otro';
      catByInst.set(inst.instId, {
        category,
        ctVal: Number(inst.ctVal || '1'),
      });
    }

    const entries: RadarUniverseEntry[] = [];
    for (const t of tickers) {
      if (!t.instId.endsWith('-USDT-SWAP')) continue;
      const meta = catByInst.get(t.instId);
      const category = meta?.category ?? 'cripto';
      if (!includeNonCrypto && category !== 'cripto') continue;
      const last = Number(t.last || '0');
      const volCcy = Number(t.volCcy24h || '0');
      const vol24hUsd = volCcy > 0 ? volCcy * last : Number(t.vol24h || '0') * last;
      entries.push({
        instId: t.instId,
        symbol: t.instId.replace('-USDT-SWAP', ''),
        category,
        vol24hUsd: Number.isFinite(vol24hUsd) ? vol24hUsd : 0,
        lastPrice: last,
      });
    }

    entries.sort((a, b) => b.vol24hUsd - a.vol24hUsd);
    return { universe: entries, usedDemo: false };
  } catch (err) {
    if (err instanceof NetworkFailureError) {
      const filtered = includeNonCrypto
        ? DEMO_UNIVERSE
        : DEMO_UNIVERSE.filter((u) => u.category === 'cripto');
      return { universe: filtered, usedDemo: true };
    }
    throw err;
  }
}

// Velas ya descargadas, para pedir solo las nuevas en escaneos posteriores
const radarCache = new Map<string, CandleHistory>();

async function loadRadarCandles(
  instId: string,
  tf: Timeframe,
  signal: AbortSignal
): Promise<CandleHistory> {
  const key = `${instId}|${tf}`;
  const history = await loadCandles(instId, tf, {
    barsBack: 0,
    cached: radarCache.get(key),
    signal,
  });
  const closed = history.candles.filter((c) => c.confirm);
  if (closed.length > 0) {
    const keepFrom = blockAnchorTs(blockOf(closed[closed.length - 1].ts, tf), tf);
    const kept = closed.filter((c) => c.ts >= keepFrom);
    radarCache.set(key, {
      candles: kept,
      fromListing: history.fromListing && kept.length === closed.length,
    });
  }
  return history;
}

/**
 * Scans `limit` (20, 40 or 60) USDT-SWAP instruments using 3 workers drawing
 * from a shared queue, feeding every REST request through the shared 110ms queue.
 */
export async function runRadarScan(params: {
  universe: readonly RadarUniverseEntry[];
  limit: 20 | 40 | 60;
  tf: Timeframe;
  jumpLambda: number;
  usedDemo: boolean;
  signal: AbortSignal;
  onItem: (item: RadarItem, completed: number, total: number) => void;
}): Promise<void> {
  const targets = params.universe.slice(0, params.limit);
  const total = targets.length;
  let nextIndex = 0;
  let completed = 0;

  const worker = async () => {
    while (!params.signal.aborted) {
      const idx = nextIndex++;
      if (idx >= total) break;
      const target = targets[idx];

      try {
        const { candles, fromListing } = params.usedDemo
          ? { candles: generateDemoCandles(target.instId, params.tf, 500), fromListing: true }
          : await loadRadarCandles(target.instId, params.tf, params.signal);

        if (params.signal.aborted) break;

        if (params.usedDemo) {
          await new Promise((r) => setTimeout(r, 45));
        }

        const analysis = analyzeCandles(candles, {
          tf: params.tf,
          jumpLambda: params.jumpLambda,
          includeHmm: false,
          fromListing,
        });

        completed += 1;
        if (analysis.sufficient && analysis.latest) {
          const b = analysis.latest;
          params.onItem(
            {
              instId: target.instId,
              symbol: target.symbol,
              category: target.category,
              vol24hUsd: target.vol24hUsd,
              lastPrice: b.close,
              tf: params.tf,
              state: b.state,
              strength: b.strength,
              direction: b.direction,
              confluence: b.confluence,
              volatility: b.volatility.label,
              exhaustion: analysis.exhaustionActive,
              scannedAt: Date.now(),
              openTs: b.ts,
            },
            completed,
            total
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') break;
        completed += 1;
      }
    }
  };

  await Promise.all([worker(), worker(), worker()]);
}
