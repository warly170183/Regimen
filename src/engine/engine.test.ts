import { describe, expect, it } from 'vitest';
import { analyzeCandles } from './analyze';
import { pickCandidateState, runClassification } from './classify';
import {
  generateDemoCandles,
  generateOscillatingRangeSeries,
  generateTrendSeries,
} from './demo';
import { computeEntryHash, simulateTamper, verifyLogChain } from './log';
import { validate } from './validate';
import { hmmFilter } from '../filters/hmm';
import { jumpStates } from '../filters/jump';
import { exhaustionAt } from '../filters/exhaustion';
import { exportCollectionCsv, exportCollectionJsonl } from '../radar/collector';
import type { CollectedMarketRow, LiveLogEntry } from '../types';

describe('Motor RÉGIMEN — Criterios de aceptación Fase 1', () => {
  it('clasifica más del 90 % de velas en 40 series de tendencia alcista y bajista de 500 velas', () => {
    let bullTotal = 0;
    let bullCorrect = 0;
    let bearTotal = 0;
    let bearCorrect = 0;

    for (let s = 0; s < 40; s++) {
      const bullSeries = generateTrendSeries(500, 1, 1000 + s);
      const bullRes = runClassification(bullSeries);
      expect(bullRes.sufficient).toBe(true);
      for (const b of bullRes.bars) {
        bullTotal++;
        if (b.state === 'alcista') bullCorrect++;
      }

      const bearSeries = generateTrendSeries(500, -1, 2000 + s);
      const bearRes = runClassification(bearSeries);
      expect(bearRes.sufficient).toBe(true);
      for (const b of bearRes.bars) {
        bearTotal++;
        if (b.state === 'bajista') bearCorrect++;
      }
    }

    const bullAcc = bullCorrect / bullTotal;
    const bearAcc = bearCorrect / bearTotal;
    expect(bullAcc).toBeGreaterThan(0.9);
    expect(bearAcc).toBeGreaterThan(0.9);
  });

  it('añadir velas posteriores no cambia estados ni volatilidad pasados (causalidad estricta)', () => {
    const full = generateDemoCandles('BTC-USDT-SWAP', '1H', 500, 1_764_532_800_000);
    const prefix = full.slice(0, 340);

    const resPrefix = analyzeCandles(prefix, { tf: '1H', includeHmm: true });
    const resFull = analyzeCandles(full, { tf: '1H', includeHmm: true });

    expect(resPrefix.bars.length).toBeGreaterThan(100);

    for (let i = 0; i < resPrefix.bars.length; i++) {
      const bp = resPrefix.bars[i];
      const bf = resFull.bars[i];
      expect(bf.ts).toBe(bp.ts);
      expect(bf.state).toBe(bp.state);
      expect(bf.strength).toBeCloseTo(bp.strength, 10);
      expect(bf.direction).toBeCloseTo(bp.direction, 10);
      expect(bf.volatility.label).toBe(bp.volatility.label);
      expect(bf.volatility.percentile).toBeCloseTo(bp.volatility.percentile, 10);

      // HMM anchored on clock-index multiples of 50 must also remain identical when truncating future bars
      const hp = resPrefix.hmmSeries[i];
      const hf = resFull.hmmSeries[i];
      if (hp === null) {
        expect(hf).toBeNull();
      } else {
        expect(hf?.label).toBe(hp.label);
        expect(hf?.probability).toBeCloseTo(hp.probability, 10);
      }
    }
  });

  it('devuelve histórico insuficiente con menos de 213 velas cerradas', () => {
    const shortSeries = generateDemoCandles('ETH-USDT-SWAP', '4H', 212);
    const res = runClassification(shortSeries);
    expect(res.sufficient).toBe(false);
    expect(res.latest).toBeNull();
  });

  it('la misma vela da el mismo resultado aunque cambie la primera vela cargada', () => {
    const all = generateOscillatingRangeSeries(4000, 5);
    const full = analyzeCandles(all, { tf: '1H', fromListing: true });
    const cut = analyzeCandles(all.slice(700), { tf: '1H', fromListing: false });

    expect(cut.bars.length).toBeGreaterThan(1000);
    const offset = full.bars.findIndex((b) => b.ts === cut.bars[0].ts);
    expect(offset).toBeGreaterThanOrEqual(0);
    cut.bars.forEach((bar, i) => {
      const ref = full.bars[offset + i];
      expect(ref.ts).toBe(bar.ts);
      expect(ref.state).toBe(bar.state);
      expect(ref.strength).toBe(bar.strength);
      expect(ref.direction).toBe(bar.direction);
      expect(full.jumpSeries[offset + i].state).toBe(cut.jumpSeries[i].state);
      expect(full.hmmSeries[offset + i]?.probability).toBe(cut.hmmSeries[i]?.probability);
    });
  });

  it('ignora velas sin confirmar (confirm: false)', () => {
    const base = generateDemoCandles('SOL-USDT-SWAP', '15m', 260);
    const withUnconfirmed = [
      ...base,
      { ...base[base.length - 1], ts: base[base.length - 1].ts + 900_000, c: 99999, h: 99999, confirm: false },
    ];
    const r1 = runClassification(base);
    const r2 = runClassification(withUnconfirmed);
    expect(r2.closedCount).toBe(r1.closedCount);
    expect(r2.latest?.state).toBe(r1.latest?.state);
    expect(r2.latest?.close).toBe(r1.latest?.close);
  });

  it('aplica histéresis correcta en pickCandidateState', () => {
    expect(pickCandidateState('alcista', 52, 30)).toBe('alcista');
    expect(pickCandidateState('transicion', 52, 30)).toBe('transicion');
    expect(pickCandidateState('transicion', 65, 55)).toBe('alcista');
    expect(pickCandidateState('rango', 46, 0)).toBe('rango');
    expect(pickCandidateState('transicion', 46, 0)).toBe('transicion');
  });
});

describe('Filtros y validación — Fases 4, 5, 6 y 9', () => {
  it('ningún filtro altera el estado principal', () => {
    const series = generateDemoCandles('BTC-USDT-SWAP', '1H', 500, 1_764_532_800_000);
    const base = runClassification(series, { tf: '1H' });
    const full = analyzeCandles(series, { tf: '1H', includeHmm: true, jumpLambda: 0.3 });

    expect(full.bars.length).toBe(base.bars.length);
    for (let i = 0; i < base.bars.length; i++) {
      expect(full.bars[i].state).toBe(base.bars[i].state);
    }

    // Jump filter & exhaustion never mutate bars
    const j = jumpStates(base.bars, 0.3);
    expect(j.length).toBe(base.bars.length);
    for (let i = 0; i < base.bars.length; i++) {
      exhaustionAt(base.bars, i);
      expect(base.bars[i].state).toBe(full.bars[i].state);
    }
    const hmm = hmmFilter(series, base.bars, '1H');
    expect(hmm.length).toBe(base.bars.length);
  });

  it('validación calcula porcentajes, duración media y casos por horizonte', () => {
    const osc = generateOscillatingRangeSeries(600, 77);
    const report = validate(osc, 'DEMO-USDT-SWAP', '1H');
    const sumPct =
      report.conf3.distribution.alcista +
      report.conf3.distribution.bajista +
      report.conf3.distribution.rango +
      report.conf3.distribution.transicion;
    expect(sumPct).toBeCloseTo(100, 4);
    expect(report.conf3.groups.length).toBe(3);
    expect(report.extras.length).toBeGreaterThan(5);
  });

  it('registro en vivo detecta edición o borrado de línea intermedia (cadena rota)', () => {
    const makeEntry = (id: string, prevHash: string, close: number): LiveLogEntry => {
      const base: Omit<LiveLogEntry, 'hash' | 'prevHash'> = {
        id,
        kind: 'close',
        instId: 'BTC-USDT-SWAP',
        tf: '15m',
        openTs: 1_700_000_000_000,
        recordedAt: 1_700_000_001_000,
        state: 'rango',
        prevState: 'transicion',
        close,
        atr: 120,
        confluence: 65,
        strength: 35,
        direction: 0,
        volatility: 'normal',
        engineVersion: '1.0.0',
        exhaustion: false,
        hmmLabel: 'rango',
        hmmProb: 0.78,
        jumpState: 'rango',
        jumpLambda: 0.3,
      };
      const payload = JSON.stringify([
        base.id,
        base.kind,
        base.instId,
        base.tf,
        base.openTs,
        base.recordedAt,
        base.state,
        base.prevState,
        base.close,
        base.atr,
        base.confluence,
        base.strength,
        base.direction,
        base.volatility,
        base.engineVersion,
        base.exhaustion,
        base.hmmLabel,
        base.hmmProb,
        base.jumpState,
        base.jumpLambda,
      ]);
      return { ...base, prevHash, hash: computeEntryHash(payload, prevHash) };
    };

    const e1 = makeEntry('1', 'GENESIS', 90000);
    const e2 = makeEntry('2', e1.hash, 90100);
    const e3 = makeEntry('3', e2.hash, 90200);

    expect(verifyLogChain([e1, e2, e3]).valid).toBe(true);
    // La prueba de alteración trabaja sobre una copia
    const original = [e1, e2, e3];
    expect(simulateTamper(original)?.detected).toBe(true);
    expect(original[1].close).toBe(90100);
    expect(verifyLogChain(original).valid).toBe(true);
    // Tamper middle entry
    const tampered = [e1, { ...e2, close: 99999 }, e3];
    expect(verifyLogChain(tampered).valid).toBe(false);
    // Delete middle entry
    expect(verifyLogChain([e1, e3]).valid).toBe(false);
  });

  it('exporta filas de recopilación de mercado en JSONL y CSV', () => {
    const row: CollectedMarketRow = {
      scanId: '1700000000000-1H',
      scannedAt: 1_700_000_000_000,
      tf: '1H',
      instId: 'BTC-USDT-SWAP',
      symbol: 'BTC',
      state: 'alcista',
      strength: 72.5,
      direction: 68.1,
      confluence: 70.7,
      lastPrice: 94500,
      vol24hUsd: 9_800_000_000,
      volatility: 'normal',
      exhaustion: false,
      isDemo: false,
    };
    const jsonl = exportCollectionJsonl([row]);
    expect(JSON.parse(jsonl).instId).toBe('BTC-USDT-SWAP');
    const csv = exportCollectionCsv([row]);
    expect(csv.split('\n').length).toBe(2);
    expect(csv).toContain('"BTC-USDT-SWAP"');
  });
});
