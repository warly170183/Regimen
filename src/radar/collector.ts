import type {
  CollectedMarketRow,
  CollectedScanCycle,
  RadarItem,
  RegimeState,
  Timeframe,
} from '../types';

const COLLECTION_ROWS_KEY = 'regimen_market_collection_rows_v1';
const COLLECTION_CYCLES_KEY = 'regimen_market_collection_cycles_v1';
const MAX_ROWS = 2400;
const MAX_CYCLES = 120;

export interface MarketCollectionState {
  cycles: CollectedScanCycle[];
  rows: CollectedMarketRow[];
  storageError: string | null;
}

export function loadMarketCollection(): MarketCollectionState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { cycles: [], rows: [], storageError: null };
  }
  try {
    const rawCycles = window.localStorage.getItem(COLLECTION_CYCLES_KEY);
    const rawRows = window.localStorage.getItem(COLLECTION_ROWS_KEY);
    const cycles = rawCycles ? (JSON.parse(rawCycles) as CollectedScanCycle[]) : [];
    const rows = rawRows ? (JSON.parse(rawRows) as CollectedMarketRow[]) : [];
    return {
      cycles: Array.isArray(cycles) ? cycles : [],
      rows: Array.isArray(rows) ? rows : [],
      storageError: null,
    };
  } catch (err) {
    return {
      cycles: [],
      rows: [],
      storageError: err instanceof Error ? err.message : 'Error leyendo recopilación',
    };
  }
}

export function recordMarketScan(params: {
  items: readonly RadarItem[];
  tf: Timeframe;
  isDemo: boolean;
  scannedAt?: number;
}): MarketCollectionState {
  const prev = loadMarketCollection();
  if (params.items.length === 0) return prev;

  const scannedAt = params.scannedAt ?? Date.now();
  const scanId = `${scannedAt}-${params.tf}`;

  const distribution: Record<RegimeState, number> = {
    alcista: 0,
    bajista: 0,
    rango: 0,
    transicion: 0,
  };

  const newRows: CollectedMarketRow[] = params.items.map((it) => {
    distribution[it.state] += 1;
    return {
      scanId,
      scannedAt,
      tf: params.tf,
      instId: it.instId,
      symbol: it.symbol,
      state: it.state,
      strength: it.strength,
      direction: it.direction,
      confluence: it.confluence,
      lastPrice: it.lastPrice,
      vol24hUsd: it.vol24hUsd,
      volatility: it.volatility,
      exhaustion: it.exhaustion,
      isDemo: params.isDemo,
    };
  });

  const cycle: CollectedScanCycle = {
    scanId,
    scannedAt,
    tf: params.tf,
    count: params.items.length,
    isDemo: params.isDemo,
    distribution,
  };

  const nextCycles = [cycle, ...prev.cycles].slice(0, MAX_CYCLES);
  const nextRows = [...newRows, ...prev.rows].slice(0, MAX_ROWS);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(COLLECTION_CYCLES_KEY, JSON.stringify(nextCycles));
      window.localStorage.setItem(COLLECTION_ROWS_KEY, JSON.stringify(nextRows));
    } catch (err) {
      return {
        cycles: nextCycles,
        rows: nextRows,
        storageError:
          err instanceof Error ? err.message : 'Espacio de navegador lleno al guardar recopilación',
      };
    }
  }

  return { cycles: nextCycles, rows: nextRows, storageError: null };
}

export function clearMarketCollection(): MarketCollectionState {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(COLLECTION_CYCLES_KEY);
    window.localStorage.removeItem(COLLECTION_ROWS_KEY);
  }
  return { cycles: [], rows: [], storageError: null };
}

export function exportCollectionJsonl(rows: readonly CollectedMarketRow[]): string {
  return rows.map((r) => JSON.stringify(r)).join('\n');
}

export function exportCollectionCsv(rows: readonly CollectedMarketRow[]): string {
  const headers = [
    'scanId',
    'scannedAt',
    'tf',
    'instId',
    'symbol',
    'state',
    'strength',
    'direction',
    'confluence',
    'lastPrice',
    'vol24hUsd',
    'volatility',
    'exhaustion',
    'isDemo',
  ];
  const lines = rows.map((r) =>
    [
      r.scanId,
      r.scannedAt,
      r.tf,
      r.instId,
      r.symbol,
      r.state,
      r.strength.toFixed(2),
      r.direction.toFixed(2),
      r.confluence !== null ? r.confluence.toFixed(2) : '',
      r.lastPrice,
      Math.round(r.vol24hUsd),
      r.volatility,
      r.exhaustion,
      r.isDemo,
    ]
      .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
      .join(',')
  );
  return [headers.join(','), ...lines].join('\n');
}
