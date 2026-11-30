import React, { useEffect, useRef, useState } from 'react';
import { REGIME_META } from '../config';
import { generateDemoCandles } from '../engine/demo';
import { validate } from '../engine/validate';
import { fetchValidationHistory, NetworkFailureError, OkxApiError } from '../okx/rest';
import type { ConfirmationReport, Timeframe, ValidationReport } from '../types';
import { formatNum, formatSigned, formatTf } from './format';

interface ValidationProps {
  instId: string;
  tf: Timeframe;
  isDemo: boolean;
  jumpLambda: number;
}

export const Validation: React.FC<ValidationProps> = ({
  instId,
  tf,
  isDemo,
  jumpLambda,
}) => {
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ loaded: number; target: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [usedDemo, setUsedDemo] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const runValidation = async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setLoading(true);
    setError(null);
    setProgress({ loaded: 0, target: 3000 });

    try {
      let candles;
      if (isDemo) {
        candles = generateDemoCandles(instId, tf, 3000);
        setUsedDemo(true);
        setProgress({ loaded: candles.length, target: 3000 });
      } else {
        try {
          candles = await fetchValidationHistory(
            instId,
            tf,
            3000,
            (loaded, target) => setProgress({ loaded, target }),
            ac.signal
          );
          setUsedDemo(false);
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (err instanceof OkxApiError) {
            setError(err.message);
            setLoading(false);
            return;
          }
          if (err instanceof NetworkFailureError) {
            candles = generateDemoCandles(instId, tf, 3000);
            setUsedDemo(true);
          } else {
            throw err;
          }
        }
      }

      if (ac.signal.aborted) return;
      const res = validate(candles, instId, tf, jumpLambda);
      setReport(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Error al validar el histórico');
    } finally {
      if (!ac.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, [instId, tf]);

  const renderConfBlock = (conf: ConfirmationReport) => (
    <div className="rounded-xl border border-white/[0.08] bg-[#111720] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-display text-sm font-semibold text-white">
          Confirmación {conf.confirmN} velas
        </h4>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {formatNum(conf.changesPer100, 1)} cambios / 100 velas · {conf.totalBars} velas evaluadas
        </span>
      </div>

      {/* Distribution & mean duration */}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-slate-400">
              <th className="py-1.5 pr-3 font-medium">Estado</th>
              <th className="py-1.5 px-2 text-right font-medium">% velas</th>
              <th className="py-1.5 pl-2 text-right font-medium">Duración media</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {(['alcista', 'bajista', 'rango', 'transicion'] as const).map((st) => {
              const meta = REGIME_META[st];
              return (
                <tr key={st}>
                  <td className="py-2 pr-3 font-medium" style={{ color: meta.color }}>
                    {meta.symbol} {meta.label}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-200">
                    {formatNum(conf.distribution[st], 1)} %
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums text-slate-300">
                    {formatNum(conf.avgDuration[st], 1)} velas
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Forward movement table at 5, 10, 20 bars */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-slate-400">
              <th className="py-1.5 pr-2 font-medium">Tras cambio</th>
              <th className="py-1.5 px-2 text-right font-medium">Casos</th>
              <th className="py-1.5 px-2 text-right font-medium">5 velas (ATR)</th>
              <th className="py-1.5 px-2 text-right font-medium">10 velas (ATR)</th>
              <th className="py-1.5 pl-2 text-right font-medium">20 velas (ATR)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {conf.groups.map((g) => {
              const meta = REGIME_META[g.state];
              const h5 = g.horizons[0];
              const h10 = g.horizons[1];
              const h20 = g.horizons[2];
              return (
                <tr key={g.state}>
                  <td className="py-2.5 pr-2 align-top">
                    <div className="font-medium whitespace-nowrap" style={{ color: meta.color }}>
                      {meta.symbol} {meta.label}
                    </div>
                    {g.delayBarsMedian !== undefined && (
                      <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        Retraso med.: {formatNum(g.delayAtrMedian ?? 0, 1)} ATR ·{' '}
                        {formatNum(g.delayBarsMedian, 0)} velas
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300 align-top">
                    {h5.cases}
                  </td>
                  {[h5, h10, h20].map((hz) => (
                    <td
                      key={hz.horizon}
                      className="py-2.5 px-2 text-right font-mono tabular-nums align-top whitespace-nowrap"
                    >
                      <div className="text-slate-200">
                        {formatSigned(hz.diffAtr, 2)} ± {formatNum(hz.ci95Atr, 2)}
                      </div>
                      <div
                        className={`text-[11px] ${
                          hz.verdict === 'Mejor'
                            ? 'text-[#2fbf8f]'
                            : hz.verdict === 'Peor'
                            ? 'text-[#ef5d6c]'
                            : 'text-slate-500'
                        }`}
                      >
                        {hz.verdict} (n={hz.cases})
                      </div>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Validación histórica · {instId.replace('-USDT-SWAP', '')} ({formatTf(tf)})
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Pagina hasta 3.000 velas cerradas. En tendencias mide avance con signo en ATR; en rango, distancia absoluta en ATR (donde positivo es peor). No optimiza parámetros.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {loading ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="min-h-[40px] rounded-lg border border-[#ef5d6c]/40 bg-[#ef5d6c]/10 px-4 py-2 text-xs font-semibold text-[#ef5d6c] cursor-pointer"
              >
                Detener ({progress?.loaded ?? 0}/{progress?.target ?? 3000})
              </button>
            ) : (
              <button
                type="button"
                onClick={runValidation}
                className="min-h-[40px] rounded-lg bg-[#2fbf8f] px-4 py-2 text-xs font-semibold text-[#07140f] hover:bg-[#38cf9d] transition-colors cursor-pointer whitespace-nowrap"
              >
                {report ? 'Recalcular 3.000 velas' : 'Validar hasta 3.000 velas'}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-[#ef5d6c]/40 bg-[#ef5d6c]/10 px-3 py-2 text-xs text-[#fca5a5]">
            OKX: {error}
          </div>
        )}

        {usedDemo && report && (
          <div className="mt-3 text-xs text-amber-300">
            Validado sobre serie simulada (DEMO · datos simulados).
          </div>
        )}
      </section>

      {report ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {renderConfBlock(report.conf3)}
            {renderConfBlock(report.conf5)}
          </div>

          {/* Extra filters validation (Exhaustion, HMM, Experimental Jump) */}
          <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-white">
                Validación de filtros (no alteran el estado)
              </h3>
              <span className="text-xs text-slate-400">
                Incluye Salto experimental (λ = {jumpLambda.toFixed(2).replace('.', ',')})
              </span>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-slate-400">
                    <th className="py-2 pr-3 font-medium">Filtro y estado</th>
                    <th className="py-2 px-2 text-right font-medium">Casos</th>
                    <th className="py-2 px-2 text-right font-medium">5 velas</th>
                    <th className="py-2 px-2 text-right font-medium">10 velas</th>
                    <th className="py-2 pl-2 text-right font-medium">20 velas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {report.extras.map((row) => (
                    <tr key={row.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 font-medium text-slate-200 whitespace-nowrap">
                        {row.label}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                        {row.horizons[0].cases}
                      </td>
                      {row.horizons.map((hz) => (
                        <td
                          key={hz.horizon}
                          className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap"
                        >
                          <div className="text-slate-200">
                            {formatSigned(hz.diffAtr, 2)} ± {formatNum(hz.ci95Atr, 2)}
                          </div>
                          <div
                            className={`text-[11px] ${
                              hz.verdict === 'Mejor'
                                ? 'text-[#2fbf8f]'
                                : hz.verdict === 'Peor'
                                ? 'text-[#ef5d6c]'
                                : 'text-slate-500'
                            }`}
                          >
                            {hz.verdict}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        !loading && (
          <section className="rounded-xl border border-white/[0.07] bg-[#111720] p-6 text-center text-xs text-slate-400">
            Pulsa «Validar hasta 3.000 velas» para medir estabilidad, retraso y movimiento posterior frente al periodo completo.
          </section>
        )
      )}
    </div>
  );
};
