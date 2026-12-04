import type { RegimeState, Timeframe, TimeframeConfig } from './types';

export const ENGINE_VERSION = '1.1.0';

// Cálculo por bloques anclados al reloj: la misma vela se calcula siempre desde el mismo punto.
export const BLOCK_SIZE = 500;
export const BLOCK_WARMUP = 1000;

export const OKX_CONFIG = {
  REST_BASE: 'https://www.okx.com',
  WS_PRIMARY: 'wss://ws.okx.com:8443/ws/v5/business',
  WS_FALLBACK: 'wss://ws.okx.com/ws/v5/business',
  CANDLES_PATH: '/api/v5/market/candles',
  HISTORY_CANDLES_PATH: '/api/v5/market/history-candles',
  TIME_PATH: '/api/v5/public/time',
  TICKERS_PATH: '/api/v5/market/tickers',
  INSTRUMENTS_PATH: '/api/v5/public/instruments',
  REST_QUEUE_INTERVAL_MS: 110,
  REST_MAX_RETRIES: 3,
  WS_PING_INTERVAL_MS: 20_000,
  WS_RECONNECT_INTERVAL_MS: 20_000,
  REST_POLL_INTERVAL_MS: 10_000,
  CANDLE_LIMIT_RECENT: 300,
  CANDLE_LIMIT_HISTORY: 100,
  VALIDATION_TARGET_CANDLES: 3000,
};

export const TIMEFRAMES: TimeframeConfig[] = [
  { id: '15m', label: '15m', bar: '15m', durationMs: 15 * 60 * 1000 },
  { id: '1H', label: '1H', bar: '1H', durationMs: 60 * 60 * 1000 },
  { id: '4H', label: '4H', bar: '4H', durationMs: 4 * 60 * 60 * 1000 },
  { id: '1Dutc', label: '1D', bar: '1Dutc', durationMs: 24 * 60 * 60 * 1000 },
];

export const TIMEFRAME_MAP: Record<Timeframe, TimeframeConfig> = {
  '15m': TIMEFRAMES[0],
  '1H': TIMEFRAMES[1],
  '4H': TIMEFRAMES[2],
  '1Dutc': TIMEFRAMES[3],
};

export const PRESET_INSTRUMENTS: Array<{ symbol: string; instId: string }> = [
  { symbol: 'BTC', instId: 'BTC-USDT-SWAP' },
  { symbol: 'ETH', instId: 'ETH-USDT-SWAP' },
  { symbol: 'TRX', instId: 'TRX-USDT-SWAP' },
  { symbol: 'SOL', instId: 'SOL-USDT-SWAP' },
  { symbol: 'XRP', instId: 'XRP-USDT-SWAP' },
  { symbol: 'SUI', instId: 'SUI-USDT-SWAP' },
];

export const WEIGHTS = {
  structure: 30,
  adx: 25,
  emas: 20,
  choppiness: 15,
  er: 10,
} as const;

export const WARMUP_INDEX = 210;
export const MIN_CLOSED_CANDLES = 213;
export const DEFAULT_CONFIRMATION = 3;

export const FRESHNESS_THRESHOLDS = {
  DELAYED_AFTER_CLOSE_MS: 90_000,
  SILENT_AFTER_DATA_MS: 120_000,
  CHECK_INTERVAL_MS: 5_000,
  LIVE_LOG_MAX_AGE_MS: 180_000,
};

export const REGIME_META: Record<
  RegimeState,
  {
    label: string;
    symbol: string;
    color: string;
    bgTint: string;
    borderTint: string;
  }
> = {
  alcista: {
    label: 'Alcista',
    symbol: '▲',
    color: '#2fbf8f',
    bgTint: 'rgba(47, 191, 143, 0.12)',
    borderTint: 'rgba(47, 191, 143, 0.35)',
  },
  bajista: {
    label: 'Bajista',
    symbol: '▼',
    color: '#ef5d6c',
    bgTint: 'rgba(239, 93, 108, 0.12)',
    borderTint: 'rgba(239, 93, 108, 0.35)',
  },
  rango: {
    label: 'En rango',
    symbol: '◆',
    color: '#e8b44a',
    bgTint: 'rgba(232, 180, 74, 0.12)',
    borderTint: 'rgba(232, 180, 74, 0.35)',
  },
  transicion: {
    label: 'En transición',
    symbol: '◇',
    color: '#56657a',
    bgTint: 'rgba(86, 101, 122, 0.16)',
    borderTint: 'rgba(86, 101, 122, 0.40)',
  },
};

export const JUMP_LAMBDAS = [0.15, 0.30, 0.60] as const;
export const DEFAULT_JUMP_LAMBDA = 0.30;
