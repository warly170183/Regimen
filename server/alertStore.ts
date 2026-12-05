import fs from 'node:fs/promises';
import path from 'node:path';

export const MAX_STORED_ALERTS = 300;

export interface StoredAlerts {
  alerts: Record<string, unknown>[];
  prefs: Record<string, unknown> | null;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function isAlert(x: unknown): x is Record<string, unknown> {
  return isRecord(x) && typeof x.id === 'string' && typeof x.dedupeKey === 'string';
}

/**
 * Historial de alertas y preferencias en un único JSON. Se escribe en un archivo
 * temporal y se renombra, así un cierre brusco nunca deja el archivo a medias.
 */
export function createAlertStore(filePath: string) {
  let chain: Promise<unknown> = Promise.resolve();

  function queued<T>(task: () => Promise<T>): Promise<T> {
    const result = chain.then(task);
    chain = result.catch(() => undefined);
    return result;
  }

  async function load(): Promise<StoredAlerts> {
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf-8')) as unknown;
      if (!isRecord(parsed)) return { alerts: [], prefs: null };
      return {
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts.filter(isAlert) : [],
        prefs: isRecord(parsed.prefs) ? parsed.prefs : null,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { alerts: [], prefs: null };
      if (err instanceof SyntaxError) {
        // Archivo dañado: se aparta para no perderlo y se empieza de cero
        await fs.rename(filePath, `${filePath}.${Date.now()}.bak`).catch(() => undefined);
        return { alerts: [], prefs: null };
      }
      throw err;
    }
  }

  async function save(data: StoredAlerts): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
    await fs.rename(tmp, filePath);
  }

  return {
    read: (): Promise<StoredAlerts> => queued(load),

    /** Sustituye lo indicado; lo que no venga en el cuerpo se conserva. */
    write: (patch: { alerts?: unknown; prefs?: unknown }): Promise<StoredAlerts> =>
      queued(async () => {
        const current = await load();
        const next: StoredAlerts = {
          alerts: Array.isArray(patch.alerts)
            ? patch.alerts.filter(isAlert).slice(0, MAX_STORED_ALERTS)
            : current.alerts,
          prefs: isRecord(patch.prefs) ? patch.prefs : current.prefs,
        };
        await save(next);
        return next;
      }),

    clearAlerts: (): Promise<StoredAlerts> =>
      queued(async () => {
        const current = await load();
        const next = { alerts: [], prefs: current.prefs };
        await save(next);
        return next;
      }),
  };
}
