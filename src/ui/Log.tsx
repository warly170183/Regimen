import React, { useMemo, useState } from 'react';
import { REGIME_META } from '../config';
import {
  exportLogCsv,
  checkTamperDetection,
  exportLogJsonl,
  summarizeLiveLog,
  type LogReadResult,
} from '../engine/log';
import type { AnalysisSummary } from '../types';
import { ConfirmButton } from './ConfirmButton';
import { formatDateTime, formatNum, formatPrice, formatSigned, formatTf, formatVolatility } from './format';

interface LogProps {
  logState: LogReadResult;
  onClearLog: () => void;
  currentAnalysisByKey: Map<string, AnalysisSummary>;
  isDemo: boolean;
}

function downloadFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const Log: React.FC<LogProps> = ({
  logState,
  onClearLog,
  currentAnalysisByKey,
  isDemo,
}) => {
  const [tamperResult, setTamperResult] = useState<string | null>(null);

  const summary = useMemo(
    () => summarizeLiveLog(logState.entries, currentAnalysisByKey),
    [logState.entries, currentAnalysisByKey]
  );

  const recentCloses = useMemo(
    () =>
      logState.entries
        .filter((e) => e.kind === 'close')
        .slice(-50)
        .reverse(),
    [logState.entries]
  );

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Registro en vivo (solo lectura hacia atrás)
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Anota cada cierre real en vivo (≤180 s tras el cierre según hora de OKX). Nunca graba datos simulados. Cada línea lleva una huella encadenada; solo funciona con la página abierta (la grabación continua pertenece a Titán).
            </p>
            <div className="mt-1.5 text-[11px] font-mono text-slate-400">
              Destino:{' '}
              <span className="text-slate-200">
                {logState.filePath}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={logState.entries.length === 0}
              onClick={() =>
                downloadFile(
                  exportLogJsonl(logState.entries),
                  'regimen-registro.jsonl',
                  'application/x-ndjson'
                )
              }
              className="min-h-[40px] rounded-lg border border-white/15 bg-[#171f2b] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] disabled:opacity-40 cursor-pointer"
            >
              Exportar JSONL
            </button>
            <button
              type="button"
              disabled={logState.entries.length === 0}
              onClick={() =>
                downloadFile(
                  exportLogCsv(logState.entries),
                  'regimen-registro.csv',
                  'text/csv;charset=utf-8'
                )
              }
              className="min-h-[40px] rounded-lg border border-white/15 bg-[#171f2b] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] disabled:opacity-40 cursor-pointer"
            >
              Exportar CSV
            </button>
          </div>
        </div>

        {isDemo && (
          <div className="mt-3 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs text-amber-200">
            Modo DEMO activo: el registro en vivo está pausado para no mezclar datos simulados.
          </div>
        )}

        {logState.storageError && (
          <div className="mt-3 rounded-lg border border-[#ef5d6c]/40 bg-[#ef5d6c]/10 px-3 py-2 text-xs text-[#fca5a5]">
            Sin acceso al registro del servidor: {logState.storageError}
          </div>
        )}

        {logState.pending > 0 && (
          <div className="mt-3 rounded-lg border border-[#e8b44a]/40 bg-[#e8b44a]/10 px-3 py-2 text-xs text-[#f6d58e]">
            {logState.pending} líneas pendientes de guardar. Se reintenta automáticamente.
          </div>
        )}

        {logState.chainBroken && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-[#ef5d6c]/50 bg-[#ef5d6c]/15 px-3 py-2.5 text-xs text-[#fca5a5]"
          >
            <span className="font-semibold text-[#ef5d6c]">Registro alterado: </span>
            la cadena de huellas está rota
            {logState.brokenAtIndex !== null
              ? ` a partir de la línea ${logState.brokenAtIndex + 1}.`
              : '.'}
          </div>
        )}

        {/* Metrics summary */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5 border-t border-white/[0.06] pt-3 text-xs">
          <div>
            <div className="text-slate-400">Cierres anotados</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-white tabular-nums">
              {summary.totalCloses}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Líneas seguimiento</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-white tabular-nums">
              {summary.totalFollowups}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Cobertura 5 / 10 / 20</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-200 tabular-nums">
              {formatNum(summary.coverage5, 0)} / {formatNum(summary.coverage10, 0)} /{' '}
              {formatNum(summary.coverage20, 0)} %
            </div>
          </div>
          <div>
            <div className="text-slate-400">Diferencias recálculo</div>
            <div className="mt-0.5 font-mono text-base font-semibold text-slate-200 tabular-nums">
              {summary.recalcDiffs}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Integridad cadena</div>
            <div
              className={`mt-0.5 text-sm font-semibold ${
                logState.chainBroken ? 'text-[#ef5d6c]' : 'text-[#2fbf8f]'
              }`}
            >
              {logState.chainBroken ? 'Rota' : 'Íntegra'}
            </div>
          </div>
        </div>

        {/* Forward results from live log */}
        {summary.totalCloses > 0 && (
          <div className="mt-4 overflow-x-auto border-t border-white/[0.06] pt-3">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-1.5 pr-3 font-medium">Resultados medidos en vivo</th>
                  <th className="py-1.5 px-2 text-right font-medium">5 velas (ATR)</th>
                  <th className="py-1.5 px-2 text-right font-medium">10 velas (ATR)</th>
                  <th className="py-1.5 pl-2 text-right font-medium">20 velas (ATR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {summary.forwardStats.map((row) => {
                  const m = REGIME_META[row.state];
                  return (
                    <tr key={row.state}>
                      <td className="py-2 pr-3 font-medium" style={{ color: m.color }}>
                        {m.symbol} {m.label}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-200">
                        {row.h5.n > 0 ? `${formatSigned(row.h5.meanAtr, 2)} (n=${row.h5.n})` : '—'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-200">
                        {row.h10.n > 0 ? `${formatSigned(row.h10.meanAtr, 2)} (n=${row.h10.n})` : '—'}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-slate-200">
                        {row.h20.n > 0 ? `${formatSigned(row.h20.meanAtr, 2)} (n=${row.h20.n})` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recorded live entries table */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-white">
            Últimos cierres registrados ({recentCloses.length})
          </h3>
          {logState.entries.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  checkTamperDetection()
                    .then((r) => {
                      if (!r) return;
                      setTamperResult(
                        r.detected && r.brokenAtIndex !== null
                          ? `Prueba sobre una copia: se alteró la línea ${r.alteredIndex + 1} y la cadena se rompió en la línea ${r.brokenAtIndex + 1}. Tu registro no se ha modificado.`
                          : 'Prueba sobre una copia: la alteración NO se detectó. Tu registro no se ha modificado.'
                      );
                    })
                    .catch(() => setTamperResult('No se pudo hacer la prueba: sin servidor.'));
                }}
                className="rounded border border-white/10 px-2.5 py-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                Probar detección de alteración
              </button>
              <ConfirmButton
                label="Vaciar registro"
                confirmLabel="Pulsa otra vez para borrar"
                onConfirm={() => {
                  setTamperResult(null);
                  onClearLog();
                }}
                className="rounded border border-[#ef5d6c]/30 px-2.5 py-1 text-[11px] text-[#ef5d6c] hover:bg-[#ef5d6c]/10 cursor-pointer"
              />
            </div>
          )}
        </div>

        {tamperResult && (
          <p role="status" className="mt-3 text-xs text-amber-200">
            {tamperResult}
          </p>
        )}

        {recentCloses.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            Aún no hay cierres registrados en vivo. Cuando cierre una vela real (15m, 1H, 4H o 1D) con la página abierta, aparecerá aquí con su huella encadenada.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-2 pr-2 font-medium">Hora</th>
                  <th className="py-2 px-2 font-medium">Inst / TF</th>
                  <th className="py-2 px-2 font-medium">Estado</th>
                  <th className="py-2 px-2 text-right font-medium">Cierre</th>
                  <th className="py-2 px-2 text-right font-medium">S / D</th>
                  <th className="py-2 px-2 font-medium">Filtros</th>
                  <th className="py-2 pl-2 text-right font-medium">Huella</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {recentCloses.map((e) => {
                  const m = REGIME_META[e.state];
                  return (
                    <tr key={e.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-2 font-mono text-slate-400 whitespace-nowrap">
                        {formatDateTime(e.openTs)}
                      </td>
                      <td className="py-2 px-2 font-mono text-slate-200 whitespace-nowrap">
                        {e.instId.replace('-USDT-SWAP', '')} · {formatTf(e.tf)}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap font-medium" style={{ color: m.color }}>
                        {m.symbol} {m.label}
                        <div className="text-[10px] text-slate-500 font-normal">
                          {formatVolatility(e.volatility)} · v{e.engineVersion}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {formatPrice(e.close)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {formatNum(e.strength, 0)} / {formatNum(e.direction, 0)}
                      </td>
                      <td className="py-2 px-2 text-slate-400 whitespace-nowrap">
                        {e.hmmLabel ? `HMM:${e.hmmLabel}` : 'HMM:—'}
                        {e.exhaustion ? ' · Agot.' : ''}
                        {e.jumpState ? ` · Salto:${e.jumpState}` : ''}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono text-[11px] text-slate-500">
                        {e.hash.slice(0, 8)}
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
