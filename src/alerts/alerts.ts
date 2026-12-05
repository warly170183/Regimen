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

// El archivo data/alertas.json del servidor es la copia principal (viaja con la carpeta
// de la app); localStorage solo sirve de caché si el servidor no responde.
const ALERTS_API = '/api/storage/alerts';

function sendToServer(method: 'PUT' | 'DELETE', body?: object): void {
  if (typeof fetch === 'undefined') return;
  void fetch(ALERTS_API, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => undefined);
}

export function saveAlerts(alerts: readonly AlertItem[]): void {
  const list = alerts.slice(0, MAX_ALERTS);
  sendToServer('PUT', { alerts: list });
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }
}

export function clearAlerts(): void {
  sendToServer('DELETE');
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(ALERTS_STORAGE_KEY);
  }
}

export function saveAlertPrefs(prefs: AlertPreferences): void {
  sendToServer('PUT', { prefs });
}

/** Completa las preferencias guardadas con los valores por defecto (por si faltan claves). */
export function normalizeAlertPrefs(raw: unknown): AlertPreferences {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<AlertPreferences>;
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const merge = <K extends string>(d: Record<K, boolean>, v: unknown): Record<K, boolean> => {
    const src = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
    const out = { ...d };
    for (const k of Object.keys(d) as K[]) out[k] = bool(src[k], d[k]);
    return out;
  };
  return {
    enabledTypes: merge(DEFAULT_ALERT_PREFS.enabledTypes, p.enabledTypes),
    enabledTfs: merge(DEFAULT_ALERT_PREFS.enabledTfs, p.enabledTfs),
    inAppBanner: bool(p.inAppBanner, DEFAULT_ALERT_PREFS.inAppBanner),
    sound: bool(p.sound, DEFAULT_ALERT_PREFS.sound),
    browserNotification: bool(p.browserNotification, DEFAULT_ALERT_PREFS.browserNotification),
  };
}

/** Lee alertas y preferencias del archivo del servidor. `null` si no responde. */
export async function fetchStoredAlerts(): Promise<{
  alerts: AlertItem[];
  prefs: AlertPreferences | null;
} | null> {
  try {
    const res = await fetch(ALERTS_API);
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; alerts?: unknown; prefs?: unknown };
    if (!data.ok) return null;
    return {
      alerts: Array.isArray(data.alerts) ? (data.alerts as AlertItem[]).slice(0, MAX_ALERTS) : [],
      prefs: data.prefs ? normalizeAlertPrefs(data.prefs) : null,
    };
  } catch {
    return null;
  }
}

/** Une dos historiales sin duplicados, el más reciente primero. */
export function mergeAlerts(a: readonly AlertItem[], b: readonly AlertItem[]): AlertItem[] {
  const seen = new Set<string>();
  return [...a, ...b]
    .sort((x, y) => y.createdAt - x.createdAt)
    .filter((x) => (seen.has(x.dedupeKey) ? false : (seen.add(x.dedupeKey), true)))
    .slice(0, MAX_ALERTS);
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
