import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { generateTrendSeries } from '../src/engine/demo';
import type { Candle } from '../src/types';
import { createTitanService, invalidationFor, TITAN_ASSETS } from './titanSignals';

const HOUR = 3_600_000;

/** Serie con un mínimo pivote en 90 y un máximo pivote en 120. */
const zigzag: Candle[] = [100, 98, 96, 90, 96, 100, 110, 115, 120, 115, 110, 108, 107].map(
  (p, i) => ({ ts: i * HOUR, o: p, h: p, l: p, c: p, vol: 1, confirm: true })
);

describe('Invalidación de la señal', () => {
  const box = { floor: 90, ceiling: 120 };

  it('usa el pivote contrario a la tendencia', () => {
    expect(invalidationFor('alcista', 107, zigzag, box)).toEqual({
      invalidacion: { inferior: 90, superior: null },
      invalidacionValida: true,
    });
    expect(invalidationFor('bajista', 107, zigzag, box)).toEqual({
      invalidacion: { inferior: null, superior: 120 },
      invalidacionValida: true,
    });
  });

  it('en rango usa la caja', () => {
    expect(invalidationFor('rango', 107, zigzag, box).invalidacion).toEqual({
      inferior: 90,
      superior: 120,
    });
  });

  it('no es válida sin nivel, con el nivel ya cruzado o en transición', () => {
    expect(invalidationFor('alcista', 89, zigzag, box).invalidacionValida).toBe(false);
    expect(invalidationFor('bajista', 121, zigzag, box).invalidacionValida).toBe(false);
    expect(invalidationFor('rango', 121, zigzag, box).invalidacionValida).toBe(false);
    expect(invalidationFor('rango', 100, zigzag, null).invalidacionValida).toBe(false);
    expect(invalidationFor('alcista', 100, zigzag.slice(0, 3), box).invalidacionValida).toBe(false);
    expect(invalidationFor('transicion', 100, zigzag, box)).toEqual({
      invalidacion: { inferior: null, superior: null },
      invalidacionValida: false,
    });
  });
});

describe('Servicio de señales', () => {
  let file: string;
  const candles = generateTrendSeries(1500, 1, 7, 0, HOUR);
  const now = () => 1500 * HOUR + 1000;
  const load = async () => ({ candles, fromListing: true });
  const lines = async () => (await fs.readFile(file, 'utf-8')).trim().split('\n');

  beforeEach(async () => {
    file = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'titan-')), 'senales.jsonl');
  });

  it('guarda una señal por activo y temporalidad, sin repetir tras reiniciar', async () => {
    const service = createTitanService(file, { load, now });
    const [a, b] = await Promise.all([service.check(), service.check()]);
    expect(a).toBe(b);
    expect(a).toBe(TITAN_ASSETS.length * 4);
    expect(await createTitanService(file, { load, now }).check()).toBe(0);
    expect(await lines()).toHaveLength(a);

    const first = JSON.parse((await lines())[0]);
    expect(first).toMatchObject({
      activo: 'BTC',
      openTs: 1499 * HOUR,
      calibrada: false,
      version: '1.1.0',
    });
    expect((await service.snapshot()).senales).toHaveLength(a);
  });

  it('si falla la descarga no escribe nada y lo declara', async () => {
    const service = createTitanService(file, {
      now,
      load: async () => {
        throw new Error('sin red');
      },
    });
    expect(await service.check()).toBe(0);
    await expect(fs.access(file)).rejects.toThrow();
    expect((await service.snapshot()).errores['BTC|1H']).toBe('sin red');
  });
});
