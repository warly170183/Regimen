import fs from 'node:fs/promises';
import path from 'node:path';
import type { CollectedMarketRow, CollectedScanCycle } from '../src/types';

/** Una lectura es única por activo, temporalidad, vela y versión del motor. */
export function rowKey(r: CollectedMarketRow): string {
  return `${r.instId}|${r.tf}|${r.openTs}|${r.engineVersion}`;
}

function isRow(x: unknown): x is CollectedMarketRow {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as Record<string, unknown>;
  return (
    typeof r.scanId === 'string' &&
    typeof r.instId === 'string' &&
    typeof r.tf === 'string' &&
    Number.isFinite(r.openTs) &&
    typeof r.engineVersion === 'string' &&
    // Los datos simulados no se guardan
    r.isDemo === false
  );
}

async function readRaw(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw err;
  }
}

function parse<T>(raw: string): T[] {
  const items: T[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      items.push(JSON.parse(line) as T);
    } catch {
      // Línea cortada o ilegible: se ignora
    }
  }
  return items;
}

async function append(filePath: string, items: readonly unknown[]): Promise<void> {
  const raw = await readRaw(filePath);
  // Una escritura cortada puede dejar la última línea sin salto
  const separator = raw.length > 0 && !raw.endsWith('\n') ? '\n' : '';
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(
    filePath,
    separator + items.map((i) => JSON.stringify(i)).join('\n') + '\n',
    'utf-8'
  );
}

/**
 * Recopilación del radar sin repetidos. Las operaciones pasan por una cola, así que
 * varias pestañas no pueden guardar dos veces la misma vela.
 */
export function createRadarStore(rowsFile: string, cyclesFile: string) {
  let chain: Promise<unknown> = Promise.resolve();
  let keys: Set<string> | null = null;

  function queued<T>(task: () => Promise<T>): Promise<T> {
    const result = chain.then(task);
    chain = result.catch(() => undefined);
    return result;
  }

  async function loadKeys(): Promise<Set<string>> {
    keys ??= new Set(parse<CollectedMarketRow>(await readRaw(rowsFile)).map(rowKey));
    return keys;
  }

  return {
    read: () =>
      queued(async () => ({
        rows: parse<CollectedMarketRow>(await readRaw(rowsFile)),
        cycles: parse<CollectedScanCycle>(await readRaw(cyclesFile)),
      })),

    /** Devuelve solo las lecturas nuevas. El resumen del barrido se guarda si aportó alguna. */
    append: (cycle: CollectedScanCycle, incoming: readonly unknown[]) =>
      queued(async (): Promise<CollectedMarketRow[]> => {
        const known = await loadKeys();
        const batch = new Set<string>();
        const added = incoming.filter(isRow).filter((r) => {
          const key = rowKey(r);
          if (known.has(key) || batch.has(key)) return false;
          batch.add(key);
          return true;
        });
        if (added.length === 0) return [];
        await append(rowsFile, added);
        batch.forEach((k) => known.add(k));
        await append(cyclesFile, [cycle]);
        return added;
      }),

    clear: () =>
      queued(async () => {
        await fs.mkdir(path.dirname(rowsFile), { recursive: true });
        await Promise.all([
          fs.writeFile(rowsFile, '', 'utf-8'),
          fs.writeFile(cyclesFile, '', 'utf-8'),
        ]);
        keys = new Set();
      }),
  };
}
