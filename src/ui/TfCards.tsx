import React from 'react';
import { REGIME_META, TIMEFRAMES } from '../config';
import type { AnalysisSummary, FreshnessStatus, Timeframe } from '../types';
import { formatNum, formatTf } from './format';

interface TfCardsProps {
  activeTf: Timeframe;
  onSelectTf: (tf: Timeframe) => void;
  analyses: Record<Timeframe, AnalysisSummary | null>;
  freshnessMap: Record<Timeframe, FreshnessStatus>;
  loadingTfs: Record<Timeframe, boolean>;
}

export const TfCards: React.FC<TfCardsProps> = ({
  activeTf,
  onSelectTf,
  analyses,
  freshnessMap,
  loadingTfs,
}) => {
  return (
    <section aria-label="Temporalidades" className="mx-auto max-w-6xl px-4 pt-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {TIMEFRAMES.map((tf) => {
          const isActive = activeTf === tf.id;
          const summary = analyses[tf.id];
          const latest = summary?.latest;
          const fresh = freshnessMap[tf.id];
          const loading = loadingTfs[tf.id];
          const hasFreshnessIssue = fresh?.delayed || fresh?.silent;

          const state = latest?.state ?? 'transicion';
          const meta = REGIME_META[state];

          return (
            <button
              key={tf.id}
              type="button"
              onClick={() => onSelectTf(tf.id)}
              aria-pressed={isActive}
              className={`min-h-[72px] text-left rounded-xl p-3 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2fbf8f] ${
                isActive
                  ? 'bg-[#171f2b] border border-white/25'
                  : 'bg-[#111720] border border-white/[0.07] hover:border-white/15'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-slate-300">
                  {formatTf(tf.id)}
                </span>
                {hasFreshnessIssue && (
                  <span className="text-[11px] font-medium text-[#e8b44a] whitespace-nowrap">
                    {fresh.silent ? 'Silencioso' : 'Atrasado'}
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-1.5">
                {loading && !summary ? (
                  <span className="text-xs text-slate-500">Cargando…</span>
                ) : summary && !summary.sufficient ? (
                  <span className="text-xs text-slate-400">Histórico insuf.</span>
                ) : latest ? (
                  <>
                    <span
                      className="text-sm font-semibold whitespace-nowrap truncate"
                      style={{ color: meta.color }}
                    >
                      {meta.symbol} {meta.label}
                    </span>
                    <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                      S {formatNum(latest.strength, 0)}
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-slate-500">Sin datos</span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
