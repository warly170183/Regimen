import { REGIME_META } from '../config';
import type { RegimeState, Timeframe, VolatilityLabel } from '../types';

/** Decimales del eje del gráfico, según la magnitud del precio. */
export function priceDecimals(price: number): number {
  const abs = Math.abs(price);
  if (!Number.isFinite(abs) || abs === 0 || abs >= 10) return 2;
  if (abs >= 1) return 4;
  return Math.min(12, 4 - Math.floor(Math.log10(abs)));
}

export function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (abs >= 10) return price.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 1) return price.toLocaleString('es-ES', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  // Precios muy pequeños: cifras significativas para que no salgan como 0,0000
  if (abs > 0 && abs < 0.01) {
    return price.toLocaleString('es-ES', { minimumSignificantDigits: 4, maximumSignificantDigits: 5 });
  }
  return price.toLocaleString('es-ES', { minimumFractionDigits: 4, maximumFractionDigits: 5 });
}

export function formatNum(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSigned(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUsdCompact(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '—';
  if (usd >= 1e9) return `${(usd / 1e9).toFixed(2).replace('.', ',')} B$`;
  if (usd >= 1e6) return `${(usd / 1e6).toFixed(1).replace('.', ',')} M$`;
  if (usd >= 1e3) return `${(usd / 1e3).toFixed(0)} k$`;
  return `${usd.toFixed(0)} $`;
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString('es-ES', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatTimeOnly(ts: number): string {
  return new Date(ts).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatVolatility(label: VolatilityLabel): string {
  if (label === 'compresion') return 'Compresión';
  if (label === 'alta') return 'Alta volatilidad';
  return 'Normal';
}

export function formatTf(tf: Timeframe): string {
  return tf === '1Dutc' ? '1D' : tf;
}

export function stateBadgeText(state: RegimeState): string {
  const m = REGIME_META[state];
  return `${m.symbol} ${m.label}`;
}
