import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { LiveLogEntry } from '../src/types';

export type LogDraft = Omit<LiveLogEntry, 'hash' | 'prevHash'>;

export interface LogSnapshot {
  entries: LiveLogEntry[];
  chainBroken: boolean;
  brokenAtIndex: number | null;
}

const GENESIS = 'GENESIS';

export function hashEntry(entry: LogDraft, prevHash: string): string {
  const payload = JSON.stringify([
    entry.id,
    entry.kind,
    entry.instId,
    entry.tf,
    entry.openTs,
    entry.recordedAt,
    entry.state,
    entry.prevState,
    entry.close,
    entry.atr,
    entry.confluence,
    entry.strength,
    entry.direction,
    entry.volatility,
    entry.engineVersion,
    entry.exhaustion,
    entry.hmmLabel,
    entry.hmmProb,
    entry.jumpState,
    entry.jumpLambda,
  ]);
  return createHash('sha256').update(`${prevHash}|${payload}`).digest('hex');
}

/** `null` representa una línea ilegible: rompe la cadena en esa posición. */
export function verifyChain(lines: ReadonlyArray<LiveLogEntry | null>): number | null {
  let expectedPrev = GENESIS;
  for (let i = 0; i < lines.length; i++) {
    const e = lines[i];
    if (!e || e.prevHash !== expectedPrev || e.hash !== hashEntry(e, e.prevHash)) return i;
    expectedPrev = e.hash;
  }
  return null;
}

function isDraft(x: unknown): x is LogDraft {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    (e.kind === 'close' || e.kind === 'followup') &&
    typeof e.instId === 'string' &&
    typeof e.tf === 'string' &&
    Number.isFinite(e.openTs) &&
    Number.isFinite(e.recordedAt) &&
    Number.isFinite(e.close)
  );
}

/**
 * Registro de solo añadir. Todas las operaciones pasan por una cola, así que
 * varias pestañas no pueden bifurcar la cadena.
 */
export function createLogStore(filePath: string) {
  let chain: Promise<unknown> = Promise.resolve();

  function queued<T>(task: () => Promise<T>): Promise<T> {
    const result = chain.then(task);
    chain = result.catch(() => undefined);
    return result;
  }

  async function readRaw(): Promise<string> {
    try {
      return await fs.readFile(filePath, 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw err;
    }
  }

  function parse(raw: string): Array<LiveLogEntry | null> {
    return raw
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
      .map((l) => {
        try {
          const value = JSON.parse(l) as unknown;
          return isDraft(value) ? (value as LiveLogEntry) : null;
        } catch {
          return null;
        }
      });
  }

  /** Lee el archivo; si tiene el formato antiguo (huella de 16 caracteres) lo aparta. */
  async function load() {
    let raw = await readRaw();
    let lines = parse(raw);
    const first = lines.find((l) => l !== null);
    if (first && typeof first.hash === 'string' && first.hash.length === 16) {
      await fs.rename(filePath, `${filePath}.${Date.now()}.bak`);
      raw = '';
      lines = [];
    }
    return { raw, lines };
  }

  function snapshot(lines: ReadonlyArray<LiveLogEntry | null>): LogSnapshot {
    const brokenAtIndex = verifyChain(lines);
    return {
      entries: lines.filter((l): l is LiveLogEntry => l !== null),
      chainBroken: brokenAtIndex !== null,
      brokenAtIndex,
    };
  }

  return {
    read: (): Promise<LogSnapshot> => queued(async () => snapshot((await load()).lines)),

    append: (incoming: readonly unknown[]): Promise<LogSnapshot> =>
      queued(async () => {
        const { raw, lines } = await load();
        const valid = lines.filter((l): l is LiveLogEntry => l !== null);
        const ids = new Set(valid.map((e) => e.id));
        let prevHash = valid.length > 0 ? valid[valid.length - 1].hash : GENESIS;
        const added: LiveLogEntry[] = [];

        for (const item of incoming) {
          if (!isDraft(item) || ids.has(item.id)) continue;
          // Pasar por JSON iguala lo que se firma con lo que se leerá del disco
          const draft = JSON.parse(JSON.stringify(item)) as LiveLogEntry;
          const hash = hashEntry(draft, prevHash);
          added.push({ ...draft, prevHash, hash });
          ids.add(draft.id);
          prevHash = hash;
        }

        if (added.length > 0) {
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          // Una escritura cortada puede dejar la última línea sin salto
          const separator = raw.length > 0 && !raw.endsWith('\n') ? '\n' : '';
          await fs.appendFile(
            filePath,
            separator + added.map((e) => JSON.stringify(e)).join('\n') + '\n',
            'utf-8'
          );
        }
        return snapshot([...lines, ...added]);
      }),

    clear: (): Promise<LogSnapshot> =>
      queued(async () => {
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, '', 'utf-8');
        return snapshot([]);
      }),

    /** Prueba de detección sobre una copia en memoria: no escribe nada. */
    simulateTamper: () =>
      queued(async () => {
        const { lines } = await load();
        if (lines.length === 0) return null;
        const alteredIndex = Math.floor(lines.length / 2);
        const copy = lines.map((e, i) =>
          i === alteredIndex && e ? { ...e, close: e.close + 12.34 } : e
        );
        const brokenAtIndex = verifyChain(copy);
        return { detected: brokenAtIndex !== null, alteredIndex, brokenAtIndex };
      }),
  };
}
