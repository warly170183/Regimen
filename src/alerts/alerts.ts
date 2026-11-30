import { REGIME_META } from '../config';
import type { AlertItem, AlertType, BarAnalysis, RegimeState, Timeframe } from '../types';

const ALERTS_STORAGE_KEY = 'regimen_alerts_v1';
const MAX_ALERTS = 300;

export interface AlertPreferences {
  enabledTypes: Record<AlertType, boolean>;
  enabledTfs: Record<Timeframe, boolean>;
  inAppBanner: boolean;
  sound: boolean;
  browserNotification: boolean;
}

export const DEFAULT_ALERT_PREFS: AlertPreferences = {
  enabledTypes: {
    cambio: true,
    agotamiento: true,
    atrasado: true,
  },
  enabledTfs: {
    '15m': true,
    '1H': true,
    '4H': true,
    '1Dutc': true,
  },
  inAppBanner: true,
  sound: false,
  browserNotification: false,
};

export function loadAlerts(): AlertItem[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(ALERTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AlertItem[];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ALERTS) : [];
  } catch {
    return [];
  }
}

export function saveAlerts(alerts: readonly AlertItem[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      ALERTS_STORAGE_KEY,
      JSON.stringify(alerts.slice(0, MAX_ALERTS))
    );
  } catch {
    // Ignore quota errors
  }
}

export function clearAlerts(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(ALERTS_STORAGE_KEY);
  }
}

export function playAlertBeep(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.11);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    // Ignore autoplay blocks
  }
}

export function sendBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore notification errors in sandboxed iframes
    }
  }
}

export function buildDedupeKey(
  type: AlertType,
  instId: string,
  tf: Timeframe,
  candleTs: number
): string {
  return `${type}:${instId}:${tf}:${candleTs}`;
}

export interface HistoricalChangeItem {
  ts: number;
  fromState: RegimeState;
  toState: RegimeState;
  close: number;
  strength: number;
  direction: number;
}

export function computeHistoricalChanges(bars: readonly BarAnalysis[]): HistoricalChangeItem[] {
  const out: HistoricalChangeItem[] = [];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].state !== bars[i - 1].state) {
      out.push({
        ts: bars[i].ts,
        fromState: bars[i - 1].state,
        toState: bars[i].state,
        close: bars[i].close,
        strength: bars[i].strength,
        direction: bars[i].direction,
      });
    }
  }
  return out.reverse();
}

export function formatAlertSummary(
  type: AlertType,
  instId: string,
  tf: Timeframe,
  opts?: { state?: RegimeState; prevState?: RegimeState; detail?: string }
): { title: string; detail: string } {
  const shortInst = instId.replace('-USDT-SWAP', '');
  const tfLabel = tf === '1Dutc' ? '1D' : tf;
  if (type === 'cambio' && opts?.state && opts?.prevState) {
    const mTo = REGIME_META[opts.state];
    const mFrom = REGIME_META[opts.prevState];
    return {
      title: `${shortInst} · ${tfLabel} pasó a ${mTo.symbol} ${mTo.label}`,
      detail: `Desde ${mFrom.symbol} ${mFrom.label} al cierre confirmado.`,
    };
  }
  if (type === 'agotamiento') {
    return {
      title: `${shortInst} · ${tfLabel} agotamiento ADX`,
      detail: opts?.detail ?? 'ADX entre 25 y 30 con pendiente de 5 velas menor que −1.',
    };
  }
  return {
    title: `${shortInst} · ${tfLabel} dato atrasado`,
    detail: opts?.detail ?? 'Superó el umbral de frescura respecto a la hora de OKX.',
  };
}
