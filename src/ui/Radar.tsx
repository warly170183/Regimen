import React, { useEffect, useMemo, useState } from 'react';
import { REGIME_META, TIMEFRAMES } from '../config';
import {
  exportCollectionCsv,
  exportCollectionJsonl,
  type MarketCollectionState,
} from '../radar/collector';
import type { AutoScanInterval, RadarItem, RegimeState, Timeframe } from '../types';
import {
  formatDateTime,
  formatNum,
  formatPrice,
  formatTf,
  formatUsdCompact,
  formatVolatility,
} from './format';
import { ConfirmButton } from './ConfirmButton';

interface RadarProps {
  scanTf: Timeframe;
  onChangeScanTf: (tf: Timeframe) => void;
  limit: 20 | 40 | 60;
  onChangeLimit: (limit: 20 | 40 | 60) => void;
  includeNonCrypto: boolean;
  onChangeIncludeNonCrypto: (val: boolean) => void;
  autoScanMinutes: AutoScanInterval;
  onChangeAutoScanMinutes: (val: AutoScanInterval) => void;
  collectEnabled: boolean;
  onChangeCollectEnabled: (val: boolean) => void;
  scanning: boolean;
  progress: { done: number; total: number };
  items: RadarItem[];
  lastScanAt: number | null;
  nextScanAt: number | null;
  usedDemo: boolean;
  error: string | null;
  collection: MarketCollectionState;
  onStartScan: () => void;
  onStopScan: () => void;
  onClearCollection: () => void;
  onSelectInstrument: (instId: string, tf: Timeframe) => void;
}

const STALE_SCAN_MS = 5 * 60 * 1000;

function downloadText(content: string, filename: string, mime: string) {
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

export const Radar: React.FC<RadarProps> = ({
  scanTf,
  onChangeScanTf,
  limit,
  onChangeLimit,
  includeNonCrypto,
  onChangeIncludeNonCrypto,
  autoScanMinutes,
  onChangeAutoScanMinutes,
  collectEnabled,
  onChangeCollectEnabled,
  scanning,
  progress,
  items,
  lastScanAt,
  nextScanAt,
  usedDemo,
  error,
  collection,
  onStartScan,
  onStopScan,
  onClearCollection,
  onSelectInstrument,
}) => {
  const [stateFilter, setStateFilter] = useState<'todos' | RegimeState>('todos');
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const isStale =
    autoScanMinutes === 0 &&
    lastScanAt !== null &&
    nowTick - lastScanAt > STALE_SCAN_MS;

  const secondsUntilNext =
    autoScanMinutes > 0 && nextScanAt !== null && !scanning
      ? Math.max(0, Math.ceil((nextScanAt - nowTick) / 1000))
      : null;

  const filteredAndSorted = useMemo(() => {
    const base =
      stateFilter === 'todos'
        ? items
        : items.filter((it) => it.state === stateFilter);

    return [...base].sort((a, b) => {
      if (stateFilter === 'rango') {
        return (b.confluence ?? 0) - (a.confluence ?? 0);
      }
      return b.strength - a.strength;
    });
  }, [items, stateFilter]);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Radar y recopilación automática
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Ordenados por volumen 24 h con 3 trabajadores sobre la cola única. Programa escaneos automáticos cada 1 o 5 min y recopila instantáneas mientras la página siga abierta. Se guarda una lectura por activo, temporalidad y vela cerrada; los datos simulados no se guardan. El orden no es una recomendación.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {scanning ? (
              <button
                type="button"
                onClick={onStopScan}
                className="min-h-[40px] rounded-lg border border-[#ef5d6c]/40 bg-[#ef5d6c]/15 px-4 py-2 text-xs font-semibold text-[#ef5d6c] cursor-pointer"
              >
                Detener ({progress.done}/{progress.total})
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartScan}
                className="min-h-[40px] rounded-lg bg-[#2fbf8f] px-4 py-2 text-xs font-semibold text-[#07140f] hover:bg-[#38cf9d] transition-colors cursor-pointer whitespace-nowrap"
              >
                Escanear ahora ({limit})
              </button>
            )}
          </div>
        </div>

        {/* Scan parameters & Auto-scan interval */}
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/[0.06] pt-3 text-xs">
          <div className="flex items-center gap-1 rounded-lg bg-[#0b0f14] p-1 border border-white/[0.06]">
            {TIMEFRAMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeScanTf(t.id)}
                className={`px-2.5 py-1 rounded text-xs font-mono transition-colors cursor-pointer ${
                  scanTf === t.id
                    ? 'bg-[#1c2533] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#0b0f14] p-1 border border-white/[0.06]">
            {([20, 40, 60] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onChangeLimit(n)}
                className={`px-2.5 py-1 rounded text-xs font-mono transition-colors cursor-pointer ${
                  limit === n ? 'bg-[#1c2533] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {n}
              </button>
            ))}
          </div>

          {/* Automatic interval selector: Manual / 1 min / 5 min */}
          <div
            className="flex items-center gap-1 rounded-lg bg-[#0b0f14] p-1 border border-white/[0.06]"
            role="group"
            aria-label="Frecuencia de escaneo automático"
          >
            {(
              [
                [0, 'Manual'],
                [1, 'Cada 1 min'],
                [5, 'Cada 5 min'],
              ] as const
            ).map(([mins, label]) => (
              <button
                key={mins}
                type="button"
                onClick={() => onChangeAutoScanMinutes(mins)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  autoScanMinutes === mins
                    ? 'bg-[#1c2533] text-[#2fbf8f]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none min-h-[36px]">
            <input
              type="checkbox"
              checked={includeNonCrypto}
              onChange={(e) => onChangeIncludeNonCrypto(e.target.checked)}
              className="h-4 w-4 accent-[#2fbf8f]"
            />
            <span>Incluir acciones y materias primas</span>
          </label>

          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none min-h-[36px]">
            <input
              type="checkbox"
              checked={collectEnabled}
              onChange={(e) => onChangeCollectEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#2fbf8f]"
            />
            <span>Guardar datos recopilados</span>
          </label>
        </div>

        {/* Auto-scan live status strip */}
        {(autoScanMinutes > 0 || lastScanAt !== null) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
            {autoScanMinutes > 0 && (
              <span className="text-[#2fbf8f] font-medium">
                Automático activo ({autoScanMinutes} min)
              </span>
            )}
            {secondsUntilNext !== null && (
              <span className="font-mono tabular-nums text-slate-300">
                Próximo escaneo en {secondsUntilNext} s
              </span>
            )}
            {lastScanAt !== null && (
              <span className="font-mono tabular-nums">
                Último barrido: {formatDateTime(lastScanAt)}
                {usedDemo ? ' (DEMO · simulado)' : ''}
              </span>
            )}
          </div>
        )}

        {/* State filter bar */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {(['todos', 'alcista', 'bajista', 'rango', 'transicion'] as const).map((st) => {
            const active = stateFilter === st;
            const meta = st === 'todos' ? null : REGIME_META[st];
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStateFilter(st)}
                className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-medium transition-colors cursor-pointer border ${
                  active
                    ? 'border-white/25 bg-[#1c2533] text-white'
                    : 'border-white/[0.06] bg-[#0b0f14] text-slate-400 hover:text-white'
                }`}
              >
                {meta ? `${meta.symbol} ${meta.label}` : 'Todos'}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-[#ef5d6c]/40 bg-[#ef5d6c]/10 px-3 py-2 text-xs text-[#fca5a5]">
            OKX: {error}
          </div>
        )}

        {isStale && !scanning && items.length > 0 && (
          <div className="mt-3 rounded-lg border border-[#e8b44a]/40 bg-[#e8b44a]/10 px-3 py-2 text-xs text-[#f6d58e]">
            Escaneo anticuado (hace más de 5 minutos). Pulsa «Escanear ahora» o activa el ciclo automático.
          </div>
        )}
      </section>

      {/* Current Scan Results */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        {filteredAndSorted.length === 0 ? (
          <p className="text-xs text-slate-400">
            {scanning
              ? `Escaneando ${progress.done} de ${progress.total} perpetuos…`
              : items.length === 0
              ? 'Pulsa «Escanear ahora» o elige «Cada 1 min» / «Cada 5 min» para analizar los perpetuos USDT más líquidos.'
              : 'Ningún instrumento coincide con el filtro seleccionado.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-2 pr-2 font-medium">Instrumento</th>
                  <th className="py-2 px-2 font-medium">Estado</th>
                  <th className="py-2 px-2 text-right font-medium">
                    {stateFilter === 'rango' ? 'Confluencia' : 'Fuerza S'}
                  </th>
                  <th className="py-2 px-2 text-right font-medium">Precio</th>
                  <th className="py-2 px-2 text-right font-medium">Vol. 24h</th>
                  <th className="py-2 pl-2 text-right font-medium">Volatilidad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredAndSorted.map((it) => {
                  const m = REGIME_META[it.state];
                  return (
                    <tr
                      key={it.instId}
                      onClick={() => onSelectInstrument(it.instId, it.tf)}
                      className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pr-2 font-mono font-semibold text-white whitespace-nowrap">
                        {it.symbol}
                        {it.exhaustion && (
                          <span className="ml-1.5 text-[10px] font-normal text-[#e8b44a]">
                            Agot.
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 font-medium whitespace-nowrap" style={{ color: m.color }}>
                        {m.symbol} {m.label}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-200">
                        {stateFilter === 'rango'
                          ? `${formatNum(it.confluence ?? 0, 0)} %`
                          : formatNum(it.strength, 1)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                        {formatPrice(it.lastPrice)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-400">
                        {formatUsdCompact(it.vol24hUsd)}
                      </td>
                      <td className="py-2.5 pl-2 text-right text-slate-400 whitespace-nowrap">
                        {formatVolatility(it.volatility)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Collected Market Sweeps History & Export */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Recopilación de mercado ({collection.cycles.length} barridos · {collection.rows.length} lecturas)
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Instantáneas guardadas tras cada escaneo completo para analizar amplitud y cambios de régimen entre activos.
            </p>
            <div className="mt-1 text-[11px] font-mono text-slate-400">
              Archivo local:{' '}
              <span className="text-slate-200">
                {collection.filePath ? collection.filePath : 'Almacenamiento del navegador'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={collection.rows.length === 0}
              onClick={() =>
                downloadText(
                  exportCollectionJsonl(collection.rows),
                  'regimen-recopilacion-radar.jsonl',
                  'application/x-ndjson'
                )
              }
              className="min-h-[36px] rounded-lg border border-white/15 bg-[#171f2b] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] disabled:opacity-40 cursor-pointer"
            >
              Exportar JSONL
            </button>
            <button
              type="button"
              disabled={collection.rows.length === 0}
              onClick={() =>
                downloadText(
                  exportCollectionCsv(collection.rows),
                  'regimen-recopilacion-radar.csv',
                  'text/csv;charset=utf-8'
                )
              }
              className="min-h-[36px] rounded-lg border border-white/15 bg-[#171f2b] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] disabled:opacity-40 cursor-pointer"
            >
              Exportar CSV
            </button>
            {collection.rows.length > 0 && (
              <ConfirmButton
                label="Vaciar"
                confirmLabel="Pulsa otra vez para borrar"
                onConfirm={onClearCollection}
                className="min-h-[36px] rounded-lg border border-[#ef5d6c]/30 px-3 py-1.5 text-xs text-[#ef5d6c] hover:bg-[#ef5d6c]/10 cursor-pointer"
              />
            )}
          </div>
        </div>

        {collection.storageError && (
          <div className="mt-3 rounded-lg border border-[#ef5d6c]/40 bg-[#ef5d6c]/10 px-3 py-2 text-xs text-[#fca5a5]">
            {collection.storageError}
          </div>
        )}

        {collection.cycles.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            Aún no hay barridos recopilados. Activa «Cada 1 min» o «Cada 5 min» o ejecuta un escaneo manual con «Guardar datos recopilados» marcado.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-2 pr-2 font-medium">Hora</th>
                  <th className="py-2 px-2 font-medium">TF</th>
                  <th className="py-2 px-2 text-right font-medium">Activos</th>
                  <th className="py-2 px-2 text-right font-medium text-[#2fbf8f]">▲ Alc.</th>
                  <th className="py-2 px-2 text-right font-medium text-[#ef5d6c]">▼ Baj.</th>
                  <th className="py-2 px-2 text-right font-medium text-[#e8b44a]">◆ Ran.</th>
                  <th className="py-2 pl-2 text-right font-medium text-slate-400">◇ Trans.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                {collection.cycles.slice(0, 20).map((c) => (
                  <tr key={c.scanId} className="hover:bg-white/[0.02]">
                    <td className="py-2 pr-2 text-slate-300 whitespace-nowrap">
                      {formatDateTime(c.scannedAt)}
                      {c.isDemo && (
                        <span className="ml-1.5 font-sans text-[10px] text-amber-300">
                          DEMO
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-slate-300">{formatTf(c.tf)}</td>
                    <td className="py-2 px-2 text-right text-slate-200">{c.count}</td>
                    <td className="py-2 px-2 text-right text-[#2fbf8f]">
                      {c.distribution.alcista}
                    </td>
                    <td className="py-2 px-2 text-right text-[#ef5d6c]">
                      {c.distribution.bajista}
                    </td>
                    <td className="py-2 px-2 text-right text-[#e8b44a]">
                      {c.distribution.rango}
                    </td>
                    <td className="py-2 pl-2 text-right text-slate-400">
                      {c.distribution.transicion}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
