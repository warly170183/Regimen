import React, { useEffect, useState } from 'react';
import { REGIME_META, WEIGHTS } from '../config';
import { computeConfluence, pickCandidateState, runClassification } from '../engine/classify';
import { clamp01 } from '../engine/indicators';
import type { AnalysisSummary, Candle, ConnectionMode, RegimeState, Timeframe } from '../types';
import { formatNum, formatPrice, formatTf } from './format';

interface ArchitectureProps {
  instId: string;
  activeTf: Timeframe;
  connectionMode: ConnectionMode;
  closedCandles: readonly Candle[];
  analysis: AnalysisSummary | null;
}

type SystemNodeId = 'rest' | 'ws' | 'store' | 'engine' | 'filters' | 'ui';

const SYSTEM_NODES: Array<{
  id: SystemNodeId;
  title: string;
  role: string;
  detail: string;
}> = [
  {
    id: 'rest',
    title: 'OKX REST',
    role: 'Histórico (2000/4500) y respaldo',
    detail:
      'Cola única secuencial (1 petición cada 110 ms, hasta 3 reintentos). Descarga velas recientes, páginas históricas, tickers y hora del servidor.',
  },
  {
    id: 'ws',
    title: 'OKX WebSocket',
    role: 'Tiempo real (4 canales)',
    detail:
      'Suscripción a candle15m, candle1H, candle4H y candle1Dutc. Keepalive ping cada 20 s, URL alternativa, reconexión y respaldo REST cada 10 s.',
  },
  {
    id: 'store',
    title: 'Almacén de velas',
    role: 'Fusión, cierres y huecos',
    detail:
      'Separa estrictamente velas cerradas (confirm = "1") de la vela en curso. Detecta huecos o velas sin cierre para recargar esa temporalidad.',
  },
  {
    id: 'engine',
    title: 'Motor puro (TS)',
    role: 'Solo velas cerradas',
    detail:
      'Calcula EMA 20/50/200, Wilder ATR/DMI/ADX, Choppiness, ER, pivotes k=3, estructura, fuerza S, dirección D, histéresis y confirmación de 3 velas.',
  },
  {
    id: 'filters',
    title: 'Filtros y Radar',
    role: 'Lectura auxiliar sin alterar estado',
    detail:
      'Agotamiento por ADX, HMM gaussiano causal, penalización por salto experimental y frescura. Ninguno modifica el estado principal.',
  },
  {
    id: 'ui',
    title: 'Interfaz y Titán',
    role: 'Visualización y RegimenAPI',
    detail:
      'Dibuja gráfico con lightweight-charts, muestra criterios, valida histórico, registra cierres en vivo y expone window.RegimenAPI.',
  },
];

export const Architecture: React.FC<ArchitectureProps> = ({
  instId,
  activeTf,
  connectionMode,
  closedCandles,
  analysis,
}) => {
  const [selectedNode, setSelectedNode] = useState<SystemNodeId>('engine');

  // Motor Laboratory state (preloaded with latest bar values so candidate === motor candidate)
  const latest = analysis?.latest ?? null;
  const [labPrevState, setLabPrevState] = useState<RegimeState>(latest?.prevState ?? 'transicion');
  const [labStructure, setLabStructure] = useState<-1 | 0 | 1>(latest?.indicators.structure ?? 0);
  const [labAdx, setLabAdx] = useState<number>(latest?.indicators.adx ?? 22);
  const [labEmaDir, setLabEmaDir] = useState<-1 | 0 | 1>(latest?.indicators.emaDirection ?? 0);
  const [labEmaAligned200, setLabEmaAligned200] = useState<boolean>(
    latest ? latest.criteria.find((c) => c.key === 'emas')?.subscore === 1 : false
  );
  const [labChop, setLabChop] = useState<number>(latest?.indicators.choppiness ?? 52);
  const [labEr, setLabEr] = useState<number>(latest?.indicators.er ?? 0.25);
  const [labDiDiff, setLabDiDiff] = useState<number>(
    latest ? latest.indicators.plusDI - latest.indicators.minusDI : 0
  );

  const syncLabFromCurrent = () => {
    if (!latest) return;
    setLabPrevState(latest.prevState);
    setLabStructure(latest.indicators.structure);
    setLabAdx(latest.indicators.adx);
    setLabEmaDir(latest.indicators.emaDirection);
    setLabEmaAligned200(
      latest.criteria.find((c) => c.key === 'emas')?.subscore === 1
    );
    setLabChop(latest.indicators.choppiness);
    setLabEr(latest.indicators.er);
    setLabDiDiff(latest.indicators.plusDI - latest.indicators.minusDI);
  };

  useEffect(() => {
    syncLabFromCurrent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest?.ts]);

  // Exact engine calculation on lab inputs
  const sStruct = Math.abs(labStructure);
  const sAdx = clamp01((labAdx - 15) / 20);
  const sEma = labEmaDir === 0 ? 0 : labEmaAligned200 ? 1 : 0.5;
  const sChop = clamp01((61.8 - labChop) / 23.6);
  const sEr = clamp01((labEr - 0.15) / 0.3);

  const labStrength =
    WEIGHTS.structure * sStruct +
    WEIGHTS.adx * sAdx +
    WEIGHTS.emas * sEma +
    WEIGHTS.choppiness * sChop +
    WEIGHTS.er * sEr;

  const diSign = labDiDiff > 0 ? 1 : labDiDiff < 0 ? -1 : 0;
  const labDirection =
    40 * labStructure +
    35 * labEmaDir * (sEma === 1 ? 1 : 0.7) +
    25 * diSign * clamp01(Math.abs(labDiDiff) / 10);

  const labCandidate = pickCandidateState(labPrevState, labStrength, labDirection);
  const labConfluence = computeConfluence(labCandidate, labStrength, labDirection);

  // Live causality proof (no future leakage)
  const [causalityResult, setCausalityResult] = useState<{
    checkedBars: number;
    mismatches: number;
  } | null>(null);

  const runCausalityCheck = () => {
    if (closedCandles.length < 240) {
      setCausalityResult({ checkedBars: 0, mismatches: 0 });
      return;
    }
    const prefix = closedCandles.slice(0, closedCandles.length - 25);
    const fullRes = runClassification(closedCandles, { tf: activeTf });
    const prefRes = runClassification(prefix, { tf: activeTf });
    let mismatches = 0;
    for (let i = 0; i < prefRes.bars.length; i++) {
      if (prefRes.bars[i].state !== fullRes.bars[i].state) mismatches++;
    }
    setCausalityResult({ checkedBars: prefRes.bars.length, mismatches });
  };

  // Titán RegimenAPI snapshot viewer
  const [apiSnapshotJson, setApiSnapshotJson] = useState<string | null>(null);
  const inspectApiSnapshot = () => {
    const api = (window as unknown as { RegimenAPI?: { snapshot: () => unknown } }).RegimenAPI;
    if (!api) return;
    const snap = api.snapshot() as Record<string, unknown> | null;
    if (!snap) return;
    const compact = {
      version: snap.version,
      instId: snap.instId,
      activeTf: snap.activeTf,
      connectionMode: snap.connectionMode,
      isDemo: snap.isDemo,
      jumpLambda: snap.jumpLambda,
      latestActive: latest
        ? {
            ts: latest.ts,
            state: latest.state,
            strength: Number(latest.strength.toFixed(2)),
            direction: Number(latest.direction.toFixed(2)),
            confluence: latest.confluence !== null ? Number(latest.confluence.toFixed(1)) : null,
          }
        : null,
    };
    setApiSnapshotJson(JSON.stringify(compact, null, 2));
  };

  const activeNode = SYSTEM_NODES.find((n) => n.id === selectedNode)!;

  return (
    <div className="space-y-4">
      {/* 1. Touchable System Map */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <h2 className="font-display text-base font-semibold text-white">
          Mapa del sistema (toca un bloque)
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Todo corre en el navegador sin backend ni IA. La vela en curso se dibuja sin entrar al motor.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SYSTEM_NODES.map((node) => {
            const active = selectedNode === node.id;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedNode(node.id)}
                className={`min-h-[60px] rounded-lg p-3 text-left transition-colors cursor-pointer border ${
                  active
                    ? 'border-[#2fbf8f]/60 bg-[#17232c] text-white'
                    : 'border-white/[0.07] bg-[#0e141d] text-slate-300 hover:border-white/20'
                }`}
              >
                <div className="text-xs font-semibold">{node.title}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{node.role}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 rounded-lg border border-white/[0.07] bg-[#0b0f14] p-3 text-xs">
          <div className="font-semibold text-white">{activeNode.title}</div>
          <p className="mt-1 text-slate-300 leading-relaxed">{activeNode.detail}</p>
        </div>
      </section>

      {/* 2. Live Candle Journey */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <h3 className="font-display text-sm font-semibold text-white">
          Recorrido de la última vela cerrada ({instId.replace('-USDT-SWAP', '')} · {formatTf(activeTf)})
        </h3>
        {latest ? (
          <ol className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4 text-xs">
            <li className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
              <div className="text-slate-400">1. Almacén ({connectionMode})</div>
              <div className="mt-1 font-mono text-slate-200 tabular-nums">
                Cierre {formatPrice(latest.close)}
              </div>
              <div className="text-[11px] text-slate-500">confirm = "1" · {closedCandles.length} velas</div>
            </li>
            <li className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
              <div className="text-slate-400">2. Indicadores</div>
              <div className="mt-1 font-mono text-slate-200 tabular-nums">
                ADX {formatNum(latest.indicators.adx, 1)} · CHOP {formatNum(latest.indicators.choppiness, 1)}
              </div>
              <div className="text-[11px] text-slate-500">
                Est. {latest.indicators.structure} · ER {formatNum(latest.indicators.er, 2)}
              </div>
            </li>
            <li className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
              <div className="text-slate-400">3. Puntuación</div>
              <div className="mt-1 font-mono text-slate-200 tabular-nums">
                S = {formatNum(latest.strength, 1)} · D = {formatNum(latest.direction, 1)}
              </div>
              <div className="text-[11px] text-slate-500">
                Candidato: {REGIME_META[latest.candidate].label}
              </div>
            </li>
            <li className="rounded-lg border border-white/[0.06] bg-[#0e141d] p-3">
              <div className="text-slate-400">4. Veredicto (3 velas)</div>
              <div
                className="mt-1 font-semibold"
                style={{ color: REGIME_META[latest.state].color }}
              >
                {REGIME_META[latest.state].symbol} {REGIME_META[latest.state].label}
              </div>
              <div className="text-[11px] text-slate-500">
                {latest.stableBars} velas estable
              </div>
            </li>
          </ol>
        ) : (
          <p className="mt-2 text-xs text-slate-400">Esperando datos suficientes.</p>
        )}
      </section>

      {/* 3. Interactive Motor Laboratory */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Laboratorio del motor
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Ajusta las entradas para verificar cómo se calculan S, D y el candidato con las reglas exactas del motor.
            </p>
          </div>
          <button
            type="button"
            onClick={syncLabFromCurrent}
            disabled={!latest}
            className="min-h-[36px] rounded-lg border border-white/15 bg-[#171f2b] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] disabled:opacity-40 cursor-pointer"
          >
            Cargar valores actuales
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Estado previo</span>
              <div className="flex gap-1">
                {(['alcista', 'bajista', 'rango', 'transicion'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setLabPrevState(st)}
                    className={`px-2 py-1 rounded text-[11px] cursor-pointer border ${
                      labPrevState === st
                        ? 'border-white/30 bg-[#1c2533] text-white'
                        : 'border-white/[0.06] bg-[#0b0f14] text-slate-400'
                    }`}
                  >
                    {REGIME_META[st].symbol}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Estructura</span>
              <div className="flex gap-1 font-mono">
                {([-1, 0, 1] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setLabStructure(v)}
                    className={`px-2.5 py-1 rounded text-[11px] cursor-pointer border ${
                      labStructure === v
                        ? 'border-white/30 bg-[#1c2533] text-white'
                        : 'border-white/[0.06] bg-[#0b0f14] text-slate-400'
                    }`}
                  >
                    {v > 0 ? '+1' : v}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300">Dirección EMA</span>
              <div className="flex items-center gap-1 font-mono">
                {([-1, 0, 1] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setLabEmaDir(v)}
                    className={`px-2.5 py-1 rounded text-[11px] cursor-pointer border ${
                      labEmaDir === v
                        ? 'border-white/30 bg-[#1c2533] text-white'
                        : 'border-white/[0.06] bg-[#0b0f14] text-slate-400'
                    }`}
                  >
                    {v > 0 ? '+1' : v}
                  </button>
                ))}
                <label className="ml-2 inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={labEmaAligned200}
                    onChange={(e) => setLabEmaAligned200(e.target.checked)}
                    className="accent-[#2fbf8f]"
                  />
                  EMA200
                </label>
              </div>
            </div>

            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>ADX (14)</span>
                <span className="font-mono tabular-nums">{formatNum(labAdx, 1)}</span>
              </div>
              <input
                type="range"
                min={5}
                max={60}
                step={0.5}
                value={labAdx}
                onChange={(e) => setLabAdx(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>Choppiness (14)</span>
                <span className="font-mono tabular-nums">{formatNum(labChop, 1)}</span>
              </div>
              <input
                type="range"
                min={20}
                max={80}
                step={0.5}
                value={labChop}
                onChange={(e) => setLabChop(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>Efficiency Ratio (20)</span>
                <span className="font-mono tabular-nums">{formatNum(labEr, 2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.01}
                value={labEr}
                onChange={(e) => setLabEr(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>

            <label className="block">
              <div className="flex justify-between text-slate-300 mb-1">
                <span>+DI − −DI</span>
                <span className="font-mono tabular-nums">{formatNum(labDiDiff, 1)}</span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={0.5}
                value={labDiDiff}
                onChange={(e) => setLabDiDiff(Number(e.target.value))}
                className="w-full accent-[#2fbf8f]"
              />
            </label>
          </div>

          <div className="rounded-lg border border-white/[0.07] bg-[#0b0f14] p-4 flex flex-col justify-between">
            <div>
              <div className="text-slate-400">Resultado del laboratorio</div>
              <div
                className="mt-2 font-display text-2xl font-bold"
                style={{ color: REGIME_META[labCandidate].color }}
              >
                {REGIME_META[labCandidate].symbol} {REGIME_META[labCandidate].label}
              </div>
              <div className="mt-2 font-mono text-xs text-slate-300 space-y-1 tabular-nums">
                <div>Fuerza S = {formatNum(labStrength, 1)} / 100</div>
                <div>Dirección D = {labDirection > 0 ? `+${formatNum(labDirection, 1)}` : formatNum(labDirection, 1)}</div>
                <div>
                  Confluencia ={' '}
                  {labConfluence !== null ? `${formatNum(labConfluence, 1)} %` : 'No aplica en transición'}
                </div>
              </div>

              {latest && (
                <div className="mt-3 border-t border-white/[0.06] pt-2 text-[11px] text-slate-400">
                  Candidato actual del motor:{' '}
                  <span style={{ color: REGIME_META[latest.candidate].color }} className="font-semibold">
                    {REGIME_META[latest.candidate].symbol} {REGIME_META[latest.candidate].label}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 border-t border-white/[0.06] pt-3 text-[11px] text-slate-400 space-y-1">
              <div className="font-semibold text-slate-300">Máquina de estados (orden estricto)</div>
              <div>1. Previo alcista, S≥50, D≥25 → Alcista</div>
              <div>2. Previo bajista, S≥50, D≤−25 → Bajista</div>
              <div>3. S≥60, D≥50 → Alcista</div>
              <div>4. S≥60, D≤−50 → Bajista</div>
              <div>5. S≤40 o (previo rango y S≤48) → Rango</div>
              <div>6. Resto → Transición · Confirma con 3 velas seguidas</div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Causality proof & Titán integration */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
          <h3 className="font-display text-sm font-semibold text-white">
            Demostración sin futuro (causalidad)
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Corta las últimas 25 velas cerradas y recalcula desde cero para comprobar que ninguna vela pasada cambia de estado.
          </p>
          <button
            type="button"
            onClick={runCausalityCheck}
            className="mt-3 min-h-[38px] rounded-lg border border-white/15 bg-[#171f2b] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] cursor-pointer"
          >
            Ejecutar prueba en vivo
          </button>
          {causalityResult && (
            <div className="mt-2.5 text-xs font-mono text-slate-300 tabular-nums">
              {causalityResult.checkedBars === 0 ? (
                <span>Se necesitan al menos 240 velas cerradas.</span>
              ) : causalityResult.mismatches === 0 ? (
                <span className="text-[#2fbf8f]">
                  0 discrepancias en {causalityResult.checkedBars} velas comprobadas.
                </span>
              ) : (
                <span className="text-[#ef5d6c]">
                  {causalityResult.mismatches} discrepancias detectadas.
                </span>
              )}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-4 sm:p-5">
          <h3 className="font-display text-sm font-semibold text-white">
            Integración en Titán (window.RegimenAPI)
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Expone <code className="font-mono text-slate-200">version</code>,{' '}
            <code className="font-mono text-slate-200">engine</code>,{' '}
            <code className="font-mono text-slate-200">snapshot()</code>,{' '}
            <code className="font-mono text-slate-200">load()</code> y{' '}
            <code className="font-mono text-slate-200">on()</code>.
          </p>
          <button
            type="button"
            onClick={inspectApiSnapshot}
            className="mt-3 min-h-[38px] rounded-lg border border-white/15 bg-[#171f2b] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1f2938] cursor-pointer"
          >
            Leer snapshot() actual
          </button>
          {apiSnapshotJson && (
            <pre className="mt-2.5 max-h-40 overflow-auto rounded-lg bg-[#0b0f14] p-2.5 font-mono text-[11px] text-slate-300 border border-white/[0.06]">
              {apiSnapshotJson}
            </pre>
          )}
        </section>
      </div>
    </div>
  );
};
