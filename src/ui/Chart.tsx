import React, { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { REGIME_META } from '../config';
import type { AnalysisSummary, Candle } from '../types';
import { priceDecimals } from './format';

interface ChartProps {
  closedCandles: readonly Candle[];
  formingCandle: Candle | null;
  analysis: AnalysisSummary | null;
  showJumpBand: boolean;
}

export const Chart: React.FC<ChartProps> = ({
  closedCandles,
  formingCandle,
  analysis,
  showJumpBand,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema200SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const stateBandSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const jumpBandSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#0e141d' },
        textColor: '#94a3b8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.04)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.04)' },
      },
      crosshair: {
        vertLine: { color: 'rgba(255, 255, 255, 0.2)', labelBackgroundColor: '#1e293b' },
        horzLine: { color: 'rgba(255, 255, 255, 0.2)', labelBackgroundColor: '#1e293b' },
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        scaleMargins: { top: 0.08, bottom: 0.16 },
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        timeVisible: true,
        secondsVisible: false,
      },
      width: el.clientWidth,
      height: 360,
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#2fbf8f',
      downColor: '#ef5d6c',
      borderUpColor: '#2fbf8f',
      borderDownColor: '#ef5d6c',
      wickUpColor: '#2fbf8f',
      wickDownColor: '#ef5d6c',
    });

    const ema20Series = chart.addSeries(LineSeries, {
      color: '#38bdf8',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const ema50Series = chart.addSeries(LineSeries, {
      color: '#a78bfa',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    // Rule: EMA 200 does NOT expand the vertical price scale
    const ema200Series = chart.addSeries(LineSeries, {
      color: '#64748b',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
    });

    const stateBandSeries = chart.addSeries(HistogramSeries, {
      priceScaleId: 'regime-band',
      priceLineVisible: false,
      lastValueVisible: false,
      base: 0,
    });
    chart.priceScale('regime-band').applyOptions({
      scaleMargins: { top: 0.9, bottom: 0.0 },
      visible: false,
    });

    const jumpBandSeries = chart.addSeries(HistogramSeries, {
      priceScaleId: 'jump-band',
      priceLineVisible: false,
      lastValueVisible: false,
      base: 0,
    });
    chart.priceScale('jump-band').applyOptions({
      scaleMargins: { top: 0.84, bottom: 0.1 },
      visible: false,
    });

    const markersPlugin = createSeriesMarkers(candleSeries, []);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    ema20SeriesRef.current = ema20Series;
    ema50SeriesRef.current = ema50Series;
    ema200SeriesRef.current = ema200Series;
    stateBandSeriesRef.current = stateBandSeries;
    jumpBandSeriesRef.current = jumpBandSeries;
    markersPluginRef.current = markersPlugin;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: Math.floor(entry.contentRect.width) });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const ema20Series = ema20SeriesRef.current;
    const ema50Series = ema50SeriesRef.current;
    const ema200Series = ema200SeriesRef.current;
    const stateBand = stateBandSeriesRef.current;
    const jumpBand = jumpBandSeriesRef.current;
    const markersPlugin = markersPluginRef.current;
    if (
      !candleSeries ||
      !ema20Series ||
      !ema50Series ||
      !ema200Series ||
      !stateBand ||
      !jumpBand ||
      !markersPlugin
    ) {
      return;
    }

    const combined = formingCandle
      ? [...closedCandles, formingCandle]
      : [...closedCandles];

    // Sin esto el eje usa 2 decimales y los activos baratos pierden los niveles
    const lastClose = closedCandles[closedCandles.length - 1]?.c;
    if (lastClose !== undefined) {
      const precision = priceDecimals(lastClose);
      const priceFormat = {
        type: 'price' as const,
        precision,
        minMove: Number((10 ** -precision).toFixed(precision)),
      };
      for (const series of [candleSeries, ema20Series, ema50Series, ema200Series]) {
        series.applyOptions({ priceFormat });
      }
    }

    candleSeries.setData(
      combined.map((c) => ({
        time: Math.floor(c.ts / 1000) as Time,
        open: c.o,
        high: c.h,
        low: c.l,
        close: c.c,
      }))
    );

    if (analysis) {
      ema20Series.setData(
        analysis.ema20Series.map((p) => ({
          time: Math.floor(p.ts / 1000) as Time,
          value: p.value,
        }))
      );
      ema50Series.setData(
        analysis.ema50Series.map((p) => ({
          time: Math.floor(p.ts / 1000) as Time,
          value: p.value,
        }))
      );
      ema200Series.setData(
        analysis.ema200Series.map((p) => ({
          time: Math.floor(p.ts / 1000) as Time,
          value: p.value,
        }))
      );

      stateBand.setData(
        analysis.stateSeries.map((s) => ({
          time: Math.floor(s.ts / 1000) as Time,
          value: 1,
          color: REGIME_META[s.state].color,
        }))
      );

      if (showJumpBand) {
        jumpBand.setData(
          analysis.jumpSeries.map((s) => ({
            time: Math.floor(s.ts / 1000) as Time,
            value: 1,
            color: REGIME_META[s.state].color,
          }))
        );
      } else {
        jumpBand.setData([]);
      }

      // Pivots + exhaustion markers
      const markers: SeriesMarker<Time>[] = [];
      const recentPivots = analysis.pivots.slice(-30);
      for (const p of recentPivots) {
        markers.push({
          time: Math.floor(p.ts / 1000) as Time,
          position: p.type === 'high' ? 'aboveBar' : 'belowBar',
          color: p.type === 'high' ? '#94a3b8' : '#94a3b8',
          shape: p.type === 'high' ? 'arrowDown' : 'arrowUp',
          text: p.type === 'high' ? 'M' : 'm',
        });
      }
      for (const idx of analysis.exhaustionIndices.slice(-10)) {
        const c = closedCandles[idx];
        if (!c) continue;
        markers.push({
          time: Math.floor(c.ts / 1000) as Time,
          position: 'aboveBar',
          color: '#e8b44a',
          shape: 'circle',
          text: 'Agot.',
        });
      }
      markers.sort((a, b) => Number(a.time) - Number(b.time));
      markersPlugin.setMarkers(markers);

      // Clear previous range box lines
      for (const line of priceLinesRef.current) {
        candleSeries.removePriceLine(line);
      }
      priceLinesRef.current = [];

      const box = analysis.latest?.rangeBox;
      if (box) {
        priceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: box.ceiling,
            color: 'rgba(232, 180, 74, 0.7)',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'Techo caja',
          }),
          candleSeries.createPriceLine({
            price: box.floor,
            color: 'rgba(232, 180, 74, 0.7)',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: 'Suelo caja',
          })
        );
      }
    } else {
      ema20Series.setData([]);
      ema50Series.setData([]);
      ema200Series.setData([]);
      stateBand.setData([]);
      jumpBand.setData([]);
      markersPlugin.setMarkers([]);
    }
  }, [closedCandles, formingCandle, analysis, showJumpBand]);

  return (
    <section className="rounded-xl border border-white/[0.08] bg-[#111720] p-3 sm:p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-medium text-slate-200">Gráfico de velas</span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 bg-[#38bdf8]" /> EMA 20
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 bg-[#a78bfa]" /> EMA 50
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 border-t border-dashed border-[#64748b]" /> EMA 200
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 border-t border-dotted border-[#e8b44a]" /> Caja rango
          </span>
        </div>
        {formingCandle && (
          <span className="text-[11px] text-slate-400">
            Vela en curso dibujada (no altera el veredicto)
          </span>
        )}
      </div>

      <div ref={containerRef} className="w-full overflow-hidden rounded-lg" />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>Franja inferior: estado confirmado por vela cerrada</span>
        {showJumpBand && (
          <span>Franja superior sobre estado: filtro de salto (experimental)</span>
        )}
      </div>
    </section>
  );
};
