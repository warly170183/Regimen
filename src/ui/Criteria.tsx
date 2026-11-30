import React from 'react';
import type { AnalysisSummary, CriterionReading } from '../types';
import { formatNum } from './format';

interface CriteriaProps {
  analysis: AnalysisSummary | null;
}

const READING_STYLE: Record<CriterionReading, { label: string; className: string }> = {
  tendencia: { label: 'Tendencia', className: 'text-[#2fbf8f]' },
  rango: { label: 'Rango', className: 'text-[#e8b44a]' },
  neutro: { label: 'Neutro', className: 'text-slate-400' },
};

export const Criteria: React.FC<CriteriaProps> = ({ analysis }) => {
  const latest = analysis?.latest;

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-base font-semibold text-white">
          Criterios de clasificación
        </h3>
        {latest && (
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-300">
            <span>Fuerza S = {formatNum(latest.strength, 1)} / 100</span>
            <span>Dirección D = {latest.direction > 0 ? `+${formatNum(latest.direction, 1)}` : formatNum(latest.direction, 1)}</span>
          </div>
        )}
      </div>

      {!latest ? (
        <p className="mt-3 text-xs text-slate-400">
          Esperando suficientes velas cerradas para desglosar los 5 criterios.
        </p>
      ) : (
        <>
          {/* S and D visual bars */}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Fuerza de tendencia S (0 a 100)</span>
                <span className="font-mono text-slate-200 tabular-nums">{formatNum(latest.strength, 1)}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-slate-200 transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, latest.strength))}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Dirección D (−100 a +100)</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  {latest.direction > 0 ? `+${formatNum(latest.direction, 1)}` : formatNum(latest.direction, 1)}
                </span>
              </div>
              <div className="relative h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/25" />
                <div
                  className="absolute top-0 bottom-0 rounded-full transition-all"
                  style={{
                    left: latest.direction >= 0 ? '50%' : `${50 + latest.direction / 2}%`,
                    width: `${Math.abs(latest.direction) / 2}%`,
                    backgroundColor: latest.direction >= 0 ? '#2fbf8f' : '#ef5d6c',
                  }}
                />
              </div>
            </div>
          </div>

          {/* 5 criteria table */}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-2 pr-3 font-medium">Criterio</th>
                  <th className="py-2 px-2 font-medium">Valor</th>
                  <th className="py-2 px-2 font-medium">Lectura</th>
                  <th className="py-2 pl-2 text-right font-medium">Aporte / Peso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {latest.criteria.map((c) => {
                  const r = READING_STYLE[c.reading];
                  return (
                    <tr key={c.key} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 font-medium text-slate-200 whitespace-nowrap">
                        {c.name}
                      </td>
                      <td className="py-2.5 px-2 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {c.displayValue}
                      </td>
                      <td className={`py-2.5 px-2 font-medium whitespace-nowrap ${r.className}`}>
                        {r.label}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {formatNum(c.contribution, 1)} / {c.weight}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {latest.rangeBox && (
            <div className="mt-3 border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                Caja de rango (100 velas): suelo{' '}
                <span className="font-mono text-slate-200 tabular-nums">
                  {formatNum(latest.rangeBox.floor, 2)}
                </span>{' '}
                · techo{' '}
                <span className="font-mono text-slate-200 tabular-nums">
                  {formatNum(latest.rangeBox.ceiling, 2)}
                </span>
              </span>
              {latest.rangeBox.outside && (
                <span className="text-[#e8b44a] font-medium">
                  Cierre actual fuera de caja
                </span>
              )}
            </div>
          )}
        </>
      )}

      <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-slate-500">
        Clasifica velas cerradas; no predice el precio ni da señales de compra o venta.
      </p>
    </section>
  );
};
