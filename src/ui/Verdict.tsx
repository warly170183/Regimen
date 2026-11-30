import React from 'react';
import { DEFAULT_CONFIRMATION, JUMP_LAMBDAS, REGIME_META } from '../config';
import type { AnalysisSummary, FreshnessStatus, Timeframe } from '../types';
import { formatNum, formatPrice, formatTf, formatVolatility } from './format';

interface VerdictProps {
  instId: string;
  tf: Timeframe;
  analysis: AnalysisSummary | null;
  freshness: FreshnessStatus;
  loading: boolean;
  isDemo: boolean;
  jumpLambda: number;
  onChangeJumpLambda: (lambda: number) => void;
  showJumpBand: boolean;
  onToggleJumpBand: () => void;
}

export const Verdict: React.FC<VerdictProps> = ({
  instId,
  tf,
  analysis,
  freshness,
  loading,
  isDemo,
  jumpLambda,
  onChangeJumpLambda,
  showJumpBand,
  onToggleJumpBand,
}) => {
  const shortInst = instId.replace('-USDT-SWAP', '');

  if (loading && !analysis) {
    return (
      <section className="rounded-xl border border-white/[0.07] bg-[#111720] p-4">
        <div className="h-6 w-40 rounded bg-white/5 animate-pulse" />
        <div className="mt-3 h-4 w-64 rounded bg-white/5 animate-pulse" />
      </section>
    );
  }

  if (!analysis || !analysis.sufficient || !analysis.latest) {
    return (
      <section className="rounded-xl border border-white/[0.07] bg-[#111720] p-4">
        <div className="text-xs text-slate-400">
          {shortInst} · {formatTf(tf)} · {analysis?.closedCount ?? 0} velas cerradas
        </div>
        <h2 className="mt-1.5 font-display text-xl font-semibold text-slate-200">
          Histórico insuficiente
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Se necesitan al menos 213 velas cerradas para completar el calentamiento (EMA 200 y pivotes).
        </p>
      </section>
    );
  }

  const bar = analysis.latest;
  const meta = REGIME_META[bar.state];
  const candidateMeta = bar.pendingCandidate ? REGIME_META[bar.pendingCandidate] : null;
  const supporting = bar.criteria.filter((c) => {
    if (bar.state === 'rango') return c.reading === 'rango';
    if (bar.state === 'alcista' || bar.state === 'bajista') return c.reading === 'tendencia';
    return c.reading === 'neutro';
  });

  const hmm = analysis.hmmLatest;
  const jumpMeta = analysis.jumpLatest ? REGIME_META[analysis.jumpLatest] : null;

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
      {/* Freshness warning strip */}
      {(freshness.delayed || freshness.silent) && (
        <div
          role="status"
          className="mb-3 rounded-lg border border-[#e8b44a]/40 bg-[#e8b44a]/10 px-3 py-2 text-xs text-[#f6d58e]"
        >
          {freshness.silent
            ? `Dato silencioso en ${formatTf(tf)}: ${freshness.silentSeconds} s sin recibir mensajes de OKX.`
            : `Dato atrasado en ${formatTf(tf)}: falta la vela cerrada tras ${freshness.delaySeconds} s del cierre.`}
        </div>
      )}

      {/* Demo notice strip */}
      {isDemo && (
        <div className="mb-3 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs text-amber-200">
          DEMO · datos simulados por fallo de red inicial. No representa cotizaciones reales de OKX.
        </div>
      )}

      {/* Primary verdict header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
            <span className="font-mono font-medium text-slate-300">{shortInst}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{formatTf(tf)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Cierre {formatPrice(bar.close)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatVolatility(bar.volatility.label)} (p{formatNum(bar.volatility.percentile, 0)})</span>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline gap-3">
            <h2
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight"
              style={{ color: meta.color }}
            >
              {meta.symbol} {meta.label}
            </h2>

            {bar.confluence !== null && (
              <span className="font-mono text-sm font-medium text-slate-200 tabular-nums">
                Confluencia {formatNum(bar.confluence, 0)} %
              </span>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
            <span className="tabular-nums">
              {bar.stableBars} {bar.stableBars === 1 ? 'vela' : 'velas'} en este estado
            </span>
            {candidateMeta && bar.pendingCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-200 tabular-nums">
                  Cambio en observación hacia {candidateMeta.symbol} {candidateMeta.label} ({bar.pendingCount}/{DEFAULT_CONFIRMATION})
                </span>
              </>
            )}
            {bar.rangeBox?.outside && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#e8b44a]">
                  Último cierre fuera de la caja de rango
                </span>
              </>
            )}
          </div>
        </div>

        {/* Strength & Direction quick readout */}
        <div className="flex items-center gap-5 border-t border-white/[0.06] pt-3 sm:border-t-0 sm:pt-0">
          <div>
            <div className="text-[11px] text-slate-400">Fuerza S</div>
            <div className="font-mono text-lg font-semibold text-white tabular-nums">
              {formatNum(bar.strength, 1)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Dirección D</div>
            <div className="font-mono text-lg font-semibold text-white tabular-nums">
              {bar.direction > 0 ? `+${formatNum(bar.direction, 1)}` : formatNum(bar.direction, 1)}
            </div>
          </div>
        </div>
      </div>

      {/* Supporting criteria & Auxiliary non-altering filters */}
      <div className="mt-4 border-t border-white/[0.06] pt-3 flex flex-col gap-2.5 text-xs">
        <div className="text-slate-300">
          <span className="text-slate-400">Criterios que lo respaldan: </span>
          {supporting.length > 0
            ? supporting.map((c) => `${c.name} (${c.displayValue})`).join(' · ')
            : 'Señales mixtas entre criterios'}
        </div>

        {/* Auxiliary filters (never change primary state) */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-slate-400">
          <div>
            <span>Filtro HMM: </span>
            {hmm ? (
              <span className="text-slate-200 font-medium">
                {REGIME_META[hmm.label].symbol} {REGIME_META[hmm.label].label} ({hmm.displayProbability})
                {hmm.comparison && (
                  <span
                    className={
                      hmm.comparison === 'coincide' ? 'text-[#2fbf8f]' : 'text-[#e8b44a]'
                    }
                  >
                    {' '}· {hmm.comparison}
                  </span>
                )}
              </span>
            ) : (
              <span className="text-slate-500">Sin ancla suficiente</span>
            )}
          </div>

          <span aria-hidden="true" className="text-slate-600">|</span>

          <div>
            <span>Agotamiento ADX: </span>
            <span className={analysis.exhaustionActive ? 'text-[#e8b44a] font-semibold' : 'text-slate-300'}>
              {analysis.exhaustionActive ? 'Activo (ADX 25–30 cayendo)' : 'Inactivo'}
            </span>
          </div>

          <span aria-hidden="true" className="text-slate-600">|</span>

          <div className="flex flex-wrap items-center gap-2">
            <span>Salto (experimental):</span>
            {jumpMeta && (
              <span style={{ color: jumpMeta.color }} className="font-medium">
                {jumpMeta.symbol} {jumpMeta.label}
              </span>
            )}
            <div className="inline-flex items-center rounded-md border border-white/10 bg-[#0b0f14] p-0.5">
              {JUMP_LAMBDAS.map((lam) => (
                <button
                  key={lam}
                  type="button"
                  onClick={() => onChangeJumpLambda(lam)}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                    jumpLambda === lam
                      ? 'bg-[#1c2533] text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  λ={lam.toFixed(2).replace('.', ',')}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleJumpBand}
              className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer ${
                showJumpBand
                  ? 'border-white/25 bg-[#1c2533] text-white'
                  : 'border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {showJumpBand ? 'Ocultar franja' : 'Ver franja'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
