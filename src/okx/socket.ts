import { OKX_CONFIG, TIMEFRAMES } from '../config';
import type { Candle, ConnectionMode, Timeframe } from '../types';
import { fetchRecentCandles, parseOkxCandleRow } from './rest';

export interface OkxStreamCallbacks {
  onCandles: (tf: Timeframe, candles: Candle[]) => void;
  onStatusChange: (mode: ConnectionMode) => void;
  onReconnectReload: () => void;
}

/**
 * Manages OKX WebSocket subscription for all 4 timeframes (`candle15m`, `candle1H`, `candle4H`, `candle1Dutc`),
 * 20s ping/pong keepalive, fallback WS URL, 20s reconnect, and 10s REST fallback polling (`limit=3`).
 */
export class OkxLiveStream {
  private instId: string;
  private callbacks: OkxStreamCallbacks;
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private restPollTimer: number | null = null;
  private useFallbackUrl = false;
  private hasConnectedOnce = false;
  private destroyed = false;
  private generation = 0;

  constructor(instId: string, callbacks: OkxStreamCallbacks) {
    this.instId = instId;
    this.callbacks = callbacks;
  }

  start(): void {
    if (this.destroyed) return;
    this.connect();
  }

  destroy(): void {
    this.destroyed = true;
    this.generation += 1;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.restPollTimer !== null) {
      window.clearInterval(this.restPollTimer);
      this.restPollTimer = null;
    }
  }

  private connect(): void {
    if (this.destroyed) return;
    const gen = this.generation;
    const url = this.useFallbackUrl ? OKX_CONFIG.WS_FALLBACK : OKX_CONFIG.WS_PRIMARY;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.destroyed || gen !== this.generation) {
          ws.close();
          return;
        }
        this.stopRestPolling();
        this.callbacks.onStatusChange('live');

        const args = TIMEFRAMES.map((tf) => ({
          channel: `candle${tf.bar}`,
          instId: this.instId,
        }));
        ws.send(JSON.stringify({ op: 'subscribe', args }));

        if (this.hasConnectedOnce) {
          this.callbacks.onReconnectReload();
        }
        this.hasConnectedOnce = true;

        if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send('ping');
          }
        }, OKX_CONFIG.WS_PING_INTERVAL_MS);
      };

      ws.onmessage = (event) => {
        if (this.destroyed || gen !== this.generation) return;
        const raw = typeof event.data === 'string' ? event.data : '';
        if (!raw || raw === 'pong') return;

        try {
          const msg = JSON.parse(raw) as {
            arg?: { channel?: string; instId?: string };
            data?: string[][];
          };
          if (!msg.arg?.channel || !Array.isArray(msg.data)) return;
          if (msg.arg.instId && msg.arg.instId !== this.instId) return;

          const ch = msg.arg.channel;
          if (!ch.startsWith('candle')) return;
          const bar = ch.slice('candle'.length) as Timeframe;
          if (!TIMEFRAMES.some((t) => t.id === bar)) return;

          const candles = msg.data.map(parseOkxCandleRow);
          this.callbacks.onCandles(bar, candles);
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        if (this.destroyed || gen !== this.generation) return;
        ws.close();
      };

      ws.onclose = () => {
        if (this.destroyed || gen !== this.generation) return;
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.ws = null;
        this.useFallbackUrl = !this.useFallbackUrl;
        this.callbacks.onStatusChange(this.hasConnectedOnce ? 'reconnecting' : 'rest');
        this.startRestPolling();
        this.scheduleReconnect();
      };
    } catch {
      this.callbacks.onStatusChange('rest');
      this.startRestPolling();
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.destroyed) {
        this.connect();
      }
    }, OKX_CONFIG.WS_RECONNECT_INTERVAL_MS);
  }

  private startRestPolling(): void {
    if (this.destroyed || this.restPollTimer !== null) return;
    this.callbacks.onStatusChange('rest');

    const pollOnce = async () => {
      if (this.destroyed) return;
      const gen = this.generation;
      for (const tf of TIMEFRAMES) {
        if (this.destroyed || gen !== this.generation) return;
        try {
          const candles = await fetchRecentCandles(this.instId, tf.id, 3);
          if (this.destroyed || gen !== this.generation) return;
          this.callbacks.onCandles(tf.id, candles);
          this.callbacks.onStatusChange('rest');
        } catch {
          // Keep trying on next poll interval
        }
      }
    };

    void pollOnce();
    this.restPollTimer = window.setInterval(pollOnce, OKX_CONFIG.REST_POLL_INTERVAL_MS);
  }

  private stopRestPolling(): void {
    if (this.restPollTimer !== null) {
      window.clearInterval(this.restPollTimer);
      this.restPollTimer = null;
    }
  }
}
