import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CollectedMarketRow } from '../src/types';
import { buildMarketScanPayload } from '../src/radar/collector';
import { createRadarStore } from './radarStore';

const payload = (openTs: number, isDemo = false, scannedAt = 1) =>
  buildMarketScanPayload({
    items: [
      {
        instId: 'BTC-USDT-SWAP',
        symbol: 'BTC',
        category: 'cripto',
        vol24hUsd: 1,
        lastPrice: 100,
        tf: '1H',
        state: 'rango',
        strength: 10,
        direction: 0,
        confluence: 50,
        volatility: 'normal',
        exhaustion: false,
        scannedAt,
        openTs,
      },
    ],
    tf: '1H',
    isDemo,
    scannedAt,
  });

describe('Recopilación del radar en el servidor', () => {
  let rows: string;
  let cycles: string;

  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'radar-'));
    rows = path.join(dir, 'rows.jsonl');
    cycles = path.join(dir, 'cycles.jsonl');
  });

  const save = (store: ReturnType<typeof createRadarStore>, p: ReturnType<typeof payload>) =>
    store.append(p.cycle, p.rows);

  it('guarda una sola fila por vela, aun con escrituras simultáneas y tras reiniciar', async () => {
    const store = createRadarStore(rows, cycles);
    const [a, b] = await Promise.all([
      save(store, payload(1000, false, 1)),
      save(store, payload(1000, false, 2)),
    ]);
    expect(a.length + b.length).toBe(1);

    const restarted = createRadarStore(rows, cycles);
    expect(await save(restarted, payload(1000, false, 3))).toHaveLength(0);
    expect(await save(restarted, payload(2000, false, 4))).toHaveLength(1);

    const data = await restarted.read();
    expect(data.rows.map((r: CollectedMarketRow) => r.openTs)).toEqual([1000, 2000]);
    expect(data.cycles).toHaveLength(2);
    expect(data.rows[0].engineVersion).toBeTruthy();
  });

  it('no guarda datos simulados', async () => {
    const store = createRadarStore(rows, cycles);
    expect(await save(store, payload(1000, true))).toHaveLength(0);
    expect(await store.read()).toEqual({ rows: [], cycles: [] });
  });

  it('tras vaciar admite de nuevo la misma vela', async () => {
    const store = createRadarStore(rows, cycles);
    await save(store, payload(1000));
    await store.clear();
    expect(await save(store, payload(1000))).toHaveLength(1);
  });
});
