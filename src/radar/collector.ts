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
  filePath?: string | null;
}

export function loadMarketCollection(): MarketCollectionState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { cycles: [], rows: [], storageError: null, filePath: null };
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
      filePath: null,
    };
  } catch (err) {
    return {
      cycles: [],
      rows: [],
      storageError: err instanceof Error ? err.message : 'Error leyendo recopilación',
      filePath: null,
    };
  }
}

export async function loadMarketCollectionFromFile(): Promise<MarketCollectionState> {
  try {
    const res = await fetch('/api/storage/radar');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      ok: boolean;
      rowsFilePath?: string;
      cycles?: CollectedScanCycle[];
      rows?: CollectedMarketRow[];
      error?: string;
    };
    if (!data.ok || !Array.isArray(data.cycles) || !Array.isArray(data.rows)) {
      throw new Error(data.error || 'Error leyendo archivo local');
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(
          COLLECTION_CYCLES_KEY,
          JSON.stringify(data.cycles.slice(0, MAX_CYCLES))
        );
        window.localStorage.setItem(
          COLLECTION_ROWS_KEY,
          JSON.stringify(data.rows.slice(0, MAX_ROWS))
        );
      } catch {
        // Ignore mirror quota error
      }
    }
    return {
      cycles: data.cycles,
      rows: data.rows,
      storageError: null,
      filePath: data.rowsFilePath ?? 'data/regimen-radar.jsonl',
    };
  } catch {
    return loadMarketCollection();
  }
}

export function buildMarketScanPayload(params: {
  items: readonly RadarItem[];
  tf: Timeframe;
  isDemo: boolean;
  scannedAt?: number;
}): { cycle: CollectedScanCycle; rows: CollectedMarketRow[] } {
  const scannedAt = params.scannedAt ?? Date.now();
  const scanId = `${scannedAt}-${params.tf}`;

  const distribution: Record<RegimeState, number> = {
    alcista: 0,
    bajista: 0,
    rango: 0,
    transicion: 0,
  };

  const rows: CollectedMarketRow[] = params.items.map((it) => {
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

  return { cycle, rows };
}

export function recordMarketScan(
  params: {
    items: readonly RadarItem[];
    tf: Timeframe;
    isDemo: boolean;
    scannedAt?: number;
  },
  prevState?: MarketCollectionState
): MarketCollectionState {
  const prev = prevState ?? loadMarketCollection();
  if (params.items.length === 0) return prev;

  const { cycle, rows: newRows } = buildMarketScanPayload(params);
  const nextCycles = [cycle, ...prev.cycles].slice(0, MAX_CYCLES);
  const nextRows = [...newRows, ...prev.rows].slice(0, MAX_ROWS);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(COLLECTION_CYCLES_KEY, JSON.stringify(nextCycles));
      window.localStorage.setItem(COLLECTION_ROWS_KEY, JSON.stringify(nextRows));
    } catch {
      // Ignore mirror quota error if local file succeeds
    }
  }

  return { cycles: nextCycles, rows: nextRows, storageError: null, filePath: prev.filePath };
}

export async function recordMarketScanToFile(
  params: {
    items: readonly RadarItem[];
    tf: Timeframe;
    isDemo: boolean;
    scannedAt?: number;
  },
  prevState?: MarketCollectionState
): Promise<MarketCollectionState> {
  const updated = recordMarketScan(params, prevState);
  if (params.items.length === 0) return updated;

  const { cycle, rows } = buildMarketScanPayload(params);
  try {
    const res = await fetch('/api/storage/radar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cycle, rows }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      rowsFilePath?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ...updated,
        storageError: data.error || `Error HTTP ${res.status} al guardar archivo local`,
      };
    }
    return {
      ...updated,
      storageError: null,
      filePath: data.rowsFilePath ?? 'data/regimen-radar.jsonl',
    };
  } catch (err) {
    return {
      ...updated,
      storageError:
        err instanceof Error ? err.message : 'No se pudo escribir el archivo local',
    };
  }
}

export function clearMarketCollection(): MarketCollectionState {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(COLLECTION_CYCLES_KEY);
    window.localStorage.removeItem(COLLECTION_ROWS_KEY);
  }
  return { cycles: [], rows: [], storageError: null, filePath: null };
}

export async function clearMarketCollectionFile(): Promise<MarketCollectionState> {
  clearMarketCollection();
  try {
    const res = await fetch('/api/storage/radar', { method: 'DELETE' });
    if (res.ok) {
      return {
        cycles: [],
        rows: [],
        storageError: null,
        filePath: 'data/regimen-radar.jsonl',
      };
    }
  } catch {
    // Ignore if offline
  }
  return { cycles: [], rows: [], storageError: null, filePath: null };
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
