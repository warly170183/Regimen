import React, { useState } from 'react';
import { REGIME_META } from '../config';
import { computeConfluence, pickCandidateState } from '../engine/classify';
import type { AnalysisSummary, ConnectionMode, RegimeState, Timeframe } from '../types';
import { formatNum, formatTf } from './format';

interface ManualProps {
  instId: string;
  activeTf: Timeframe;
  connectionMode: ConnectionMode;
  closedCount: number;
  analysis: AnalysisSummary | null;
}

const QUIZ_QUESTIONS = [
  {
    q: '¿Cuándo cambia el estado confirmado en RÉGIMEN?',
    options: [
      'En cuanto el precio cruza una EMA dentro de la vela en curso.',
      'Tras 3 velas cerradas seguidas con el mismo estado candidato.',
      'Cuando lo indica el filtro HMM o el salto experimental.',
    ],
    correct: 1,
    explain:
      'El motor ignora la vela en curso y exige 3 velas cerradas consecutivas con el mismo candidato.',
  },
  {
    q: 'En la pestaña Validación, ¿qué significa una diferencia positiva (+0,13 ATR) tras pasar a Rango?',
    options: [
      'Que el mercado se movió más de lo habitual (peor para un rango).',
      'Que el mercado se mantuvo más quieto que la media.',
      'Que es señal de compra automática.',
    ],
    correct: 0,
    explain:
      'En rango se mide la distancia absoluta |cierre futuro − cierre actual| / ATR: un valor positivo indica mayor desplazamiento que la media general.',
  },
  {
    q: '¿Qué hacen los filtros (Agotamiento, HMM y Salto) sobre el veredicto principal?',
    options: [
      'Lo sustituyen cuando la probabilidad HMM supera el 90 %.',
      'Nunca cambian el estado principal; son lecturas auxiliares.',
      'Envían órdenes a OKX automáticamente.',
    ],
    correct: 1,
    explain:
      'Ningún filtro altera el estado principal y en las pruebas históricas ninguno ha demostrado ventaja predictiva.',
  },
];

export const Manual: React.FC<ManualProps> = ({
  instId,
  activeTf,
  connectionMode,
  closedCount,
  analysis,
}) => {
  const [simS, setSimS] = useState(64);
  const [simD, setSimD] = useState(55);
  const [simPrev, setSimPrev] = useState<RegimeState>('transicion');
  const [simValN, setSimValN] = useState(40);
  const [simValDiff, setSimValDiff] = useState(0.25);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  const simCandidate = pickCandidateState(simPrev, simS, simD);
  const simConf = computeConfluence(simCandidate, simS, simD);
  const simCi = 1.96 * (1.2 / Math.sqrt(Math.max(1, simValN)));
  const simValVerdict =
    simValN < 30
      ? 'Pocos casos (<30)'
      : simValDiff - simCi > 0
      ? 'Mejor (intervalo excluye 0)'
      : simValDiff + simCi < 0
      ? 'Peor (intervalo excluye 0)'
      : 'Sin diferencia (incluye el 0)';

  return (
    <div className="space-y-4">
      {/* Mandatory Clear Notice */}
      <section className="rounded-xl border border-[#e8b44a]/35 bg-[#e8b44a]/10 p-4 sm:p-5">
        <h2 className="font-display text-base font-semibold text-white">
          Manual de RÉGIMEN — Qué hace y qué no hace
        </h2>
        <p className="mt-1.5 text-xs text-slate-200 leading-relaxed">
          RÉGIMEN clasifica el estado actual de un criptoactivo de OKX como{' '}
          <strong className="text-[#2fbf8f]">alcista</strong>,{' '}
          <strong className="text-[#ef5d6c]">bajista</strong>,{' '}
          <strong className="text-[#e8b44a]">en rango</strong> o{' '}
          <strong className="text-slate-300">en transición</strong> en 15m, 1H, 4H y 1D.{' '}
          <strong>No predice el precio, no da señales de compra o venta y no envía órdenes.</strong>
        </p>
      </section>

      {/* Live Self-Check */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <h3 className="font-display text-sm font-semibold text-white">
          Comprobación en vivo
        </h3>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
            <div className="text-slate-400">Instrumento / TF</div>
            <div className="mt-1 font-mono text-slate-200">
              {instId.replace('-USDT-SWAP', '')} · {formatTf(activeTf)}
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
            <div className="text-slate-400">Conexión</div>
            <div className="mt-1 font-mono text-slate-200">{connectionMode}</div>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
            <div className="text-slate-400">Velas cerradas</div>
            <div className="mt-1 font-mono text-slate-200 tabular-nums">
              {closedCount} {closedCount >= 213 ? '(OK)' : '(<213)'}
            </div>
          </div>
          <div className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
            <div className="text-slate-400">Estado actual</div>
            <div
              className="mt-1 font-semibold"
              style={{
                color: analysis?.latest
                  ? REGIME_META[analysis.latest.state].color
                  : '#94a3b8',
              }}
            >
              {analysis?.latest
                ? `${REGIME_META[analysis.latest.state].symbol} ${REGIME_META[analysis.latest.state].label}`
                : 'Sin veredicto'}
            </div>
          </div>
        </div>
      </section>

      {/* Simulators (Verdict + Validation) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5 text-xs">
          <h3 className="font-display text-sm font-semibold text-white">
            Simulador de veredicto
          </h3>
          <div className="mt-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Estado previo</span>
              <div className="flex gap-1">
                {(['alcista', 'bajista', 'rango', 'transicion'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setSimPrev(st)}
                    className={`px-2 py-1 rounded border cursor-pointer ${
                      simPrev === st
                        ? 'border-white/30 bg-[#1c2533] text-white'
                        : 'border-white/[0.06] bg-[#0b0f14] text-slate-400'
                    }`}
                  >
                    {REGIME_META[st].symbol}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>Fuerza S</span>
                <span className="font-mono tabular-nums">{simS}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={simS}
                onChange={(e) => setSimS(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>Dirección D</span>
                <span className="font-mono tabular-nums">{simD}</span>
              </div>
              <input
                type="range"
                min={-100}
                max={100}
                value={simD}
                onChange={(e) => setSimD(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>
            <div className="rounded-lg border border-white/[0.06] bg-[#0b0f14] p-3">
              <span className="text-slate-400">Candidato: </span>
              <span
                className="font-semibold"
                style={{ color: REGIME_META[simCandidate].color }}
              >
                {REGIME_META[simCandidate].symbol} {REGIME_META[simCandidate].label}
              </span>
              {simConf !== null && (
                <span className="ml-2 font-mono text-slate-300">
                  · Confluencia {formatNum(simConf, 0)} %
                </span>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5 text-xs">
          <h3 className="font-display text-sm font-semibold text-white">
            Simulador de validación (IC 95 %)
          </h3>
          <div className="mt-3 space-y-2.5">
            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>Número de casos</span>
                <span className="font-mono tabular-nums">{simValN}</span>
              </div>
              <input
                type="range"
                min={5}
                max={400}
                value={simValN}
                onChange={(e) => setSimValN(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>Diferencia medida (ATR)</span>
                <span className="font-mono tabular-nums">{formatNum(simValDiff, 2)}</span>
              </div>
              <input
                type="range"
                min={-0.6}
                max={0.8}
                step={0.05}
                value={simValDiff}
                onChange={(e) => setSimValDiff(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>
            <div className="rounded-lg border border-white/[0.06] bg-[#0b0f14] p-3 font-mono tabular-nums">
              <div>
                IC aprox. 95 %: {simValDiff >= 0 ? '+' : ''}
                {formatNum(simValDiff, 2)} ± {formatNum(simCi, 2)} ATR
              </div>
              <div className="mt-1 font-sans text-slate-300">Lectura: {simValVerdict}</div>
            </div>
          </div>
        </section>
      </div>

      {/* Screen tour, decision tree, steps, troubleshooting & glossary */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5 space-y-4 text-xs leading-relaxed">
        <div>
          <h3 className="font-display text-sm font-semibold text-white">
            Recorrido por pantallas y pasos de uso
          </h3>
          <ul className="mt-2 space-y-1 text-slate-300 list-disc pl-4">
            <li><strong>Estado</strong>: veredicto actual, confluencia, filtros auxiliares, gráfico con EMAs/pivotes/caja y los 5 criterios.</li>
            <li><strong>Validación</strong>: descarga hasta 3.000 velas cerradas y compara qué pasó a 5, 10 y 20 velas tras cada cambio.</li>
            <li><strong>Registro</strong>: guarda cada cierre real en vivo con huella encadenada y exporta en JSONL o CSV.</li>
            <li><strong>Radar</strong>: escanea 20, 40 o 60 perpetuos USDT por volumen para ver su régimen actual.</li>
            <li><strong>Alertas</strong>: avisa en pantalla, sonido o navegador al cerrar una vela en vivo (solo con la página abierta).</li>
            <li><strong>Arquitectura</strong>: mapa del sistema, laboratorio del motor y comprobación sin futuro.</li>
          </ul>
        </div>

        <div className="border-t border-white/[0.06] pt-3">
          <h3 className="font-display text-sm font-semibold text-white">
            Glosario y problemas frecuentes
          </h3>
          <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 text-slate-300">
            <div>
              <dt className="font-semibold text-white">Histéresis</dt>
              <dd className="text-slate-400">Exige menos fuerza para mantener un estado (S≥50) que para iniciarlo (S≥60), evitando cambios continuos.</dd>
            </div>
            <div>
              <dt className="font-semibold text-white">Confluencia (no es probabilidad)</dt>
              <dd className="text-slate-400">Resume alineación de fuerza y dirección en tendencia, o 100−S en rango. No predice acierto futuro.</dd>
            </div>
            <div>
              <dt className="font-semibold text-white">Error OKX vs DEMO</dt>
              <dd className="text-slate-400">Un símbolo inexistente muestra el error real de OKX sin simular datos. Solo un fallo de red inicial activa DEMO.</dd>
            </div>
            <div>
              <dt className="font-semibold text-white">Grabación en segundo plano</dt>
              <dd className="text-slate-400">El navegador detiene timers al cerrar o suspender la pestaña. La grabación continua corresponde a Titán.</dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Measured Empirical Results (Section 7 of technical document) */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5 text-xs">
        <h3 className="font-display text-sm font-semibold text-white">
          Resultados medidos de referencia (30-11-2026 · OKX BTC, ETH, SOL)
        </h3>
        <p className="mt-1 text-slate-400">
          El motor reconoce bien las tendencias limpias, pero confunde parte de los rangos amplios con tendencias y llega con una mediana de ~36 velas de retraso. En el histórico real (hasta 3.000 velas por serie) no se observa ventaja clara ni en el motor ni en los filtros.
        </p>

        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-1.5 pr-2 font-medium">Serie</th>
                  <th className="py-1.5 px-1.5 text-right font-medium">Alcista</th>
                  <th className="py-1.5 px-1.5 text-right font-medium">Bajista</th>
                  <th className="py-1.5 px-1.5 text-right font-medium">Rango</th>
                  <th className="py-1.5 pl-1.5 text-right font-medium">Cambios/100</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums text-slate-300">
                <tr>
                  <td className="py-1.5 pr-2 font-sans">Tendencia alcista sim.</td>
                  <td className="py-1.5 px-1.5 text-right">97 %</td>
                  <td className="py-1.5 px-1.5 text-right">0 %</td>
                  <td className="py-1.5 px-1.5 text-right">0 %</td>
                  <td className="py-1.5 pl-1.5 text-right">1,2</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-sans">Tendencia bajista sim.</td>
                  <td className="py-1.5 px-1.5 text-right">0 %</td>
                  <td className="py-1.5 px-1.5 text-right">96 %</td>
                  <td className="py-1.5 px-1.5 text-right">0 %</td>
                  <td className="py-1.5 pl-1.5 text-right">1,2</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-sans">Rango oscilante sim.</td>
                  <td className="py-1.5 px-1.5 text-right">17 %</td>
                  <td className="py-1.5 px-1.5 text-right">21 %</td>
                  <td className="py-1.5 px-1.5 text-right">42 %</td>
                  <td className="py-1.5 pl-1.5 text-right">11,6</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-sans">Paseo aleatorio</td>
                  <td className="py-1.5 px-1.5 text-right">17 %</td>
                  <td className="py-1.5 px-1.5 text-right">17 %</td>
                  <td className="py-1.5 px-1.5 text-right">50 %</td>
                  <td className="py-1.5 pl-1.5 text-right">6,0</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-sans">Real OKX (conf. 3)</td>
                  <td className="py-1.5 px-1.5 text-right">12 %</td>
                  <td className="py-1.5 px-1.5 text-right">21 %</td>
                  <td className="py-1.5 px-1.5 text-right">47 %</td>
                  <td className="py-1.5 pl-1.5 text-right">6,5</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-sans">Real OKX (conf. 5)</td>
                  <td className="py-1.5 px-1.5 text-right">13 %</td>
                  <td className="py-1.5 px-1.5 text-right">21 %</td>
                  <td className="py-1.5 px-1.5 text-right">49 %</td>
                  <td className="py-1.5 pl-1.5 text-right">4,3</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-white/[0.08] text-slate-400">
                  <th className="py-1.5 pr-2 font-medium">Estado / velas</th>
                  <th className="py-1.5 px-2 text-right font-medium">Casos (c.3)</th>
                  <th className="py-1.5 pl-2 text-right font-medium">Dif. ATR (IC 95 %)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums text-slate-300">
                <tr><td className="py-1.5 pr-2 font-sans">Alcista 5 / 10 / 20</td><td className="py-1.5 px-2 text-right">252</td><td className="py-1.5 pl-2 text-right">+0,08±0,26 · +0,35±0,43 · +0,55±0,63</td></tr>
                <tr><td className="py-1.5 pr-2 font-sans">Bajista 5 / 10 / 20</td><td className="py-1.5 px-2 text-right">338</td><td className="py-1.5 pl-2 text-right">+0,19±0,19 · +0,16±0,24 · +0,19±0,35</td></tr>
                <tr><td className="py-1.5 pr-2 font-sans">Rango 5 / 10 / 20</td><td className="py-1.5 px-2 text-right">682</td><td className="py-1.5 pl-2 text-right">+0,01±0,11 · +0,13±0,16 · +0,08±0,26</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Interactive Quiz */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5 text-xs">
        <h3 className="font-display text-sm font-semibold text-white">
          Cuestionario rápido
        </h3>
        <div className="mt-3 space-y-4">
          {QUIZ_QUESTIONS.map((item, qIdx) => {
            const picked = quizAnswers[qIdx];
            return (
              <div key={qIdx} className="space-y-1.5">
                <div className="font-medium text-slate-200">
                  {qIdx + 1}. {item.q}
                </div>
                <div className="space-y-1">
                  {item.options.map((opt, oIdx) => {
                    const isPicked = picked === oIdx;
                    const isRight = oIdx === item.correct;
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        onClick={() =>
                          setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))
                        }
                        className={`block w-full text-left rounded-lg border px-3 py-2 transition-colors cursor-pointer ${
                          isPicked
                            ? isRight
                              ? 'border-[#2fbf8f]/60 bg-[#2fbf8f]/15 text-white'
                              : 'border-[#ef5d6c]/60 bg-[#ef5d6c]/15 text-white'
                            : 'border-white/[0.06] bg-[#0b0f14] text-slate-300 hover:border-white/20'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {picked !== undefined && (
                  <p className="text-[11px] text-slate-400">{item.explain}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
