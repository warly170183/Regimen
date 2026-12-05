import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAlertStore, MAX_STORED_ALERTS } from './alertStore';

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'regimen-alerts-'));
  file = path.join(dir, 'alertas.json');
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const alert = (i: number) => ({ id: `a${i}`, dedupeKey: `k${i}`, type: 'cambio' });

describe('alertStore', () => {
  it('devuelve vacío si no hay archivo', async () => {
    expect(await createAlertStore(file).read()).toEqual({ alerts: [], prefs: null });
  });

  it('guarda alertas y preferencias por separado y las conserva', async () => {
    const store = createAlertStore(file);
    await store.write({ alerts: [alert(1), { nope: true }] });
    await store.write({ prefs: { sound: true } });
    const again = await createAlertStore(file).read();
    expect(again.alerts).toEqual([alert(1)]);
    expect(again.prefs).toEqual({ sound: true });
  });

  it('limita el historial y vacía solo las alertas', async () => {
    const store = createAlertStore(file);
    const many = Array.from({ length: MAX_STORED_ALERTS + 20 }, (_, i) => alert(i));
    await store.write({ alerts: many, prefs: { sound: false } });
    expect((await store.read()).alerts).toHaveLength(MAX_STORED_ALERTS);
    const cleared = await store.clearAlerts();
    expect(cleared).toEqual({ alerts: [], prefs: { sound: false } });
  });

  it('aparta un archivo dañado sin fallar', async () => {
    await fs.writeFile(file, '{roto', 'utf-8');
    expect(await createAlertStore(file).read()).toEqual({ alerts: [], prefs: null });
    const files = await fs.readdir(dir);
    expect(files.some((f) => f.endsWith('.bak'))).toBe(true);
  });
});
