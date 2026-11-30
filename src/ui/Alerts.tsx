import React, { useMemo } from 'react';
import { REGIME_META, TIMEFRAMES } from '../config';
import {
  clearAlerts,
  computeHistoricalChanges,
  type AlertPreferences,
} from '../alerts/alerts';
import type { AlertItem, AlertType, AnalysisSummary, Timeframe } from '../types';
import { formatDateTime, formatNum, formatPrice, formatTf } from './format';

interface AlertsProps {
  instId: string;
  activeTf: Timeframe;
  analysis: AnalysisSummary | null;
  alerts: AlertItem[];
  prefs: AlertPreferences;
  onUpdatePrefs: (next: AlertPreferences) => void;
  onClearAlerts: () => void;
}

export const Alerts: React.FC<AlertsProps> = ({
  instId,
  activeTf,
  analysis,
  alerts,
  prefs,
  onUpdatePrefs,
  onClearAlerts,
}) => {
  const historicalChanges = useMemo(() => {
    if (!analysis || !analysis.bars.length) return [];
    return computeHistoricalChanges(analysis.bars).slice(0, 60);
  }, [analysis]);

  const toggleType = (type: AlertType) => {
    onUpdatePrefs({
      ...prefs,
      enabledTypes: {
        ...prefs.enabledTypes,
        [type]: !prefs.enabledTypes[type],
      },
    });
  };

  const toggleTf = (tf: Timeframe) => {
    onUpdatePrefs({
      ...prefs,
      enabledTfs: {
        ...prefs.enabledTfs,
        [tf]: !prefs.enabledTfs[tf],
      },
    });
  };

  const requestNotificationPermission = async () => {
    if (!prefs.browserNotification && 'Notification' in window) {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore
      }
    }
    onUpdatePrefs({
      ...prefs,
      browserNotification: !prefs.browserNotification,
    });
  };

  return (
    <div className="space-y-4">
      {/* Alert configuration */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Alertas en vivo
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Solo se disparan al cerrarse una vela real en vivo o por dato atrasado. Sin avisos repetidos (guarda los últimos 300).{' '}
              <span className="text-slate-200 font-medium">
                Solo funcionan con la página abierta.
              </span>
            </p>
          </div>
          {alerts.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearAlerts();
                onClearAlerts();
              }}
              className="self-start rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Limpiar historial
            </button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3 border-t border-white/[0.06] pt-3 text-xs">
          <div>
            <div className="font-medium text-slate-300 mb-2">Tipos</div>
            <div className="space-y-1.5">
              {(
                [
                  ['cambio', 'Cambio de estado'],
                  ['agotamiento', 'Agotamiento nuevo'],
                  ['atrasado', 'Dato atrasado (>90 s)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.enabledTypes[key]}
                    onChange={() => toggleType(key)}
                    className="h-4 w-4 accent-[#2fbf8f]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="font-medium text-slate-300 mb-2">Temporalidades</div>
            <div className="grid grid-cols-2 gap-1.5">
              {TIMEFRAMES.map((t) => (
                <label key={t.id} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.enabledTfs[t.id]}
                    onChange={() => toggleTf(t.id)}
                    className="h-4 w-4 accent-[#2fbf8f]"
                  />
                  <span className="font-mono">{t.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="font-medium text-slate-300 mb-2">Entrega</div>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.inAppBanner}
                  onChange={() =>
                    onUpdatePrefs({ ...prefs, inAppBanner: !prefs.inAppBanner })
                  }
                  className="h-4 w-4 accent-[#2fbf8f]"
                />
                <span>Aviso en pantalla</span>
              </label>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.sound}
                  onChange={() => onUpdatePrefs({ ...prefs, sound: !prefs.sound })}
                  className="h-4 w-4 accent-[#2fbf8f]"
                />
                <span>Sonido</span>
              </label>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.browserNotification}
                  onChange={requestNotificationPermission}
                  className="h-4 w-4 accent-[#2fbf8f]"
                />
                <span>Notificación del navegador</span>
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Live alerts list */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <h3 className="font-display text-sm font-semibold text-white">
          Avisos recibidos en vivo ({alerts.length})
        </h3>

        {alerts.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            No se han disparado avisos en vivo todavía. Mantén la página abierta para recibir alertas al cierre de vela real.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-white/[0.06] text-xs">
            {alerts.map((a) => (
              <li key={a.id} className="py-2.5 flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-medium text-slate-100">{a.title}</div>
                  <div className="text-slate-400">{a.detail}</div>
                </div>
                <div className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                  {formatDateTime(a.createdAt)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Separate recalculated historical changes */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-white">
            Historial recalculado con las velas cargadas
          </h3>
          <span className="font-mono text-xs text-slate-400">
            {instId.replace('-USDT-SWAP', '')} · {formatTf(activeTf)}
          </span>
        </div>

        {historicalChanges.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            Sin cambios de régimen en la ventana cargada.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-2 pr-2 font-medium">Fecha</th>
                  <th className="py-2 px-2 font-medium">De</th>
                  <th className="py-2 px-2 font-medium">A</th>
                  <th className="py-2 px-2 text-right font-medium">Cierre</th>
                  <th className="py-2 pl-2 text-right font-medium">S / D</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {historicalChanges.map((ch) => {
                  const mFrom = REGIME_META[ch.fromState];
                  const mTo = REGIME_META[ch.toState];
                  return (
                    <tr key={ch.ts}>
                      <td className="py-2 pr-2 font-mono text-slate-400 whitespace-nowrap">
                        {formatDateTime(ch.ts)}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap" style={{ color: mFrom.color }}>
                        {mFrom.symbol} {mFrom.label}
                      </td>
                      <td className="py-2 px-2 font-medium whitespace-nowrap" style={{ color: mTo.color }}>
                        {mTo.symbol} {mTo.label}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-200">
                        {formatPrice(ch.close)}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-slate-300">
                        {formatNum(ch.strength, 0)} / {formatNum(ch.direction, 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
