import { describe, expect, it } from 'vitest';
import type { Candle } from '../types';
import { buildTrades, groupFor, judge, simulate, SPLIT, type Trade } from './filterTest';

const M15 = 900_000;
const H1 = 3_600_000;
const flat = (n: number, start = 0, step = M15): Candle[] =>
  Array.from({ length: n }, (_, i) => ({
    ts: start + i * step, o: 100, h: 100.5, l: 99.5, c: 100, vol: 1, confirm: true,
  }));
const withBar = (i: number, patch: Partial<Candle>) => {
  const c = flat(30);
  c[i] = { ...c[i], ...patch };
  return c;
};

describe('Operación simulada (ATR = 1: stop 1,5 y objetivo 3)', () => {
  it('si una vela toca stop y objetivo cuenta el stop', () => {
    expect(simulate(withBar(3, { h: 104, l: 98 }), 0, 1, 1, M15)!.grossR).toBeCloseTo(-1);
  });
  it('alcanza el objetivo en largo y en corto', () => {
    expect(simulate(withBar(3, { h: 103.2 }), 0, 1, 1, M15)!.grossR).toBeCloseTo(2);
    expect(simulate(withBar(3, { l: 96.8 }), 0, -1, 1, M15)!.grossR).toBeCloseTo(2);
  });
  it('un salto de apertura más allá del stop sale a la apertura', () => {
    expect(simulate(withBar(3, { o: 97, h: 97, l: 97 }), 0, 1, 1, M15)!.grossR).toBeCloseTo(-2);
  });
  it('sale por tiempo y los costes restan', () => {
    const r = simulate(flat(30), 0, 1, 1, M15)!;
    expect(r.grossR).toBe(0);
    // 200 * 0,00075 + 100 * 0,0001 * 6/8 = 0,1575 sobre un riesgo de 1,5
    expect(r.netR).toBeCloseTo(-0.105, 6);
    expect(r.exitTs).toBe(25 * M15);
  });
  it('descarta la operación si hay huecos o no quedan velas', () => {
    const gap = flat(30);
    gap.splice(5, 1);
    expect(simulate(gap, 0, 1, 1, M15)).toBeNull();
    expect(simulate(flat(10), 0, 1, 1, M15)).toBeNull();
  });
});

describe('Causalidad y criterio', () => {
  it('solo usa velas del régimen ya cerradas', () => {
    const entry = flat(200, SPLIT.start);
    const regime = Array.from({ length: 50 }, (_, i) => ({
      ts: SPLIT.start + i * H1,
      state: (i === 20 ? 'alcista' : 'rango') as 'alcista' | 'rango',
    }));
    const hit = buildTrades('BTC', entry, '15m', regime, '1H').filter((t) => t.group === 'favor');
    // La vela 20 cierra en la hora 21: solo entonces puede usarse, durante una hora
    expect(hit.map((t) => (t.entryTs - SPLIT.start) / H1)).toEqual([21, 21.25, 21.5, 21.75]);
  });

  it('clasifica según la dirección', () => {
    expect(groupFor('alcista', 1)).toBe('favor');
    expect(groupFor('alcista', -1)).toBe('contra');
    expect(groupFor('bajista', -1)).toBe('favor');
    expect(groupFor('transicion', 1)).toBe('transicion');
  });

  it('aprueba solo con ventaja suficiente en reservado, activos y exploración', () => {
    const make = (edge: number): Trade[] =>
      ['BTC', 'ETH', 'TRX', 'SUI'].flatMap((asset) =>
        [SPLIT.start, SPLIT.reserved].flatMap((from) =>
          Array.from({ length: 40 }, (_, w) =>
            (['favor', 'contra'] as const).map((group) => ({
              asset,
              period: from === SPLIT.start ? ('exploracion' as const) : ('reservado' as const),
              group,
              side: 1 as const,
              entryTs: from + w * 7 * 86_400_000,
              netR: group === 'favor' ? edge : 0,
              grossR: 0,
            }))
          ).flat()
        )
      );
    expect(judge(make(0.3), ['BTC', 'ETH', 'TRX', 'SUI']).passed).toBe(true);
    expect(judge(make(0.05), ['BTC', 'ETH', 'TRX', 'SUI']).passed).toBe(false);
  });
});
