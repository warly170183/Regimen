import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createLogStore, type LogDraft } from './logStore';

const draft = (id: string, close: number): LogDraft => ({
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
  engineVersion: '1.1.0',
  exhaustion: false,
  hmmLabel: 'rango',
  hmmProb: 0.78,
  jumpState: 'rango',
  jumpLambda: 0.3,
});

describe('Registro en el servidor', () => {
  let file: string;

  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'regimen-'));
    file = path.join(dir, 'registro.jsonl');
  });

  it('escrituras simultáneas no bifurcan la cadena ni duplican líneas', async () => {
    const store = createLogStore(file);
    await Promise.all([
      store.append([draft('1', 1), draft('2', 2)]),
      store.append([draft('2', 2), draft('3', 3)]),
    ]);
    const result = await store.read();
    expect(result.entries.map((e) => e.id)).toEqual(['1', '2', '3']);
    expect(result.entries[0].hash).toHaveLength(64);
    expect(result.chainBroken).toBe(false);
  });

  it('detecta ediciones y borrados intermedios, y la prueba no escribe', async () => {
    const store = createLogStore(file);
    await store.append([draft('1', 1), draft('2', 2), draft('3', 3)]);
    const original = await fs.readFile(file, 'utf-8');

    expect((await store.simulateTamper())?.detected).toBe(true);
    expect(await fs.readFile(file, 'utf-8')).toBe(original);

    const lines = original.trim().split('\n');
    await fs.writeFile(file, `${lines[0]}\n${lines[2]}\n`);
    expect((await store.read()).brokenAtIndex).toBe(1);

    await fs.writeFile(file, original.replace('"close":2', '"close":9'));
    expect((await store.read()).brokenAtIndex).toBe(1);
  });

  it('aparta un archivo con el formato antiguo sin borrarlo', async () => {
    const old = JSON.stringify({ ...draft('1', 1), prevHash: 'GENESIS', hash: '0123456789abcdef' });
    await fs.writeFile(file, `${old}\n`);
    expect((await createLogStore(file).read()).entries).toHaveLength(0);
    const names = await fs.readdir(path.dirname(file));
    expect(names.some((n) => n.endsWith('.bak'))).toBe(true);
  });
});
