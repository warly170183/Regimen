import express, { type Request, type Response } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const LOG_FILE = path.join(DATA_DIR, 'regimen-registro.jsonl');
const RADAR_CYCLES_FILE = path.join(DATA_DIR, 'regimen-radar-ciclos.jsonl');
const RADAR_ROWS_FILE = path.join(DATA_DIR, 'regimen-radar.jsonl');

const MAX_RADAR_CYCLES = 500;
const MAX_RADAR_ROWS = 12000;

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function readJsonl<T>(filePath: string): Promise<T[]> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const items: T[] = [];
    for (const line of lines) {
      try {
        items.push(JSON.parse(line) as T);
      } catch {
        // Keep malformed line detectable if needed; skip invalid JSON
      }
    }
    return items;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return [];
    throw err;
  }
}

async function appendJsonl<T>(filePath: string, items: readonly T[]): Promise<void> {
  if (items.length === 0) return;
  await ensureDataDir();
  const payload = items.map((item) => JSON.stringify(item)).join('\n') + '\n';
  await fs.appendFile(filePath, payload, 'utf-8');
}

async function writeJsonl<T>(filePath: string, items: readonly T[]): Promise<void> {
  await ensureDataDir();
  const payload =
    items.length > 0 ? items.map((item) => JSON.stringify(item)).join('\n') + '\n' : '';
  await fs.writeFile(filePath, payload, 'utf-8');
}

function isValidRecord(obj: unknown): obj is Record<string, unknown> {
  return typeof obj === 'object' && obj !== null && !Array.isArray(obj);
}

async function startServer() {
  await ensureDataDir();

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Live Log API (data/regimen-registro.jsonl)
  app.get('/api/storage/log', async (_req: Request, res: Response) => {
    try {
      const entries = await readJsonl<Record<string, unknown>>(LOG_FILE);
      res.json({
        ok: true,
        filePath: 'data/regimen-registro.jsonl',
        entries,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error leyendo archivo local',
      });
    }
  });

  app.post('/api/storage/log', async (req: Request, res: Response) => {
    try {
      const body = req.body as { entries?: unknown };
      if (!Array.isArray(body?.entries)) {
        res.status(400).json({ ok: false, error: 'Se requiere un arreglo entries' });
        return;
      }

      const incoming = body.entries.filter(
        (e): e is Record<string, unknown> =>
          isValidRecord(e) && typeof e.id === 'string' && typeof e.hash === 'string'
      );

      const existing = await readJsonl<Record<string, unknown>>(LOG_FILE);
      const existingIds = new Set(existing.map((e) => String(e.id)));
      const toAppend = incoming.filter((e) => !existingIds.has(String(e.id)));

      await appendJsonl(LOG_FILE, toAppend);

      res.json({
        ok: true,
        filePath: 'data/regimen-registro.jsonl',
        appended: toAppend.length,
        total: existing.length + toAppend.length,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error escribiendo archivo local',
      });
    }
  });

  app.post('/api/storage/log/tamper-test', async (_req: Request, res: Response) => {
    try {
      const existing = await readJsonl<Record<string, unknown>>(LOG_FILE);
      if (existing.length === 0) {
        res.status(400).json({ ok: false, error: 'El archivo está vacío' });
        return;
      }
      const mid = Math.floor(existing.length / 2);
      const curClose = Number(existing[mid].close ?? 0);
      existing[mid] = { ...existing[mid], close: curClose + 12.34 };
      await writeJsonl(LOG_FILE, existing);
      res.json({ ok: true, entries: existing });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error en prueba de alteración',
      });
    }
  });

  app.delete('/api/storage/log', async (_req: Request, res: Response) => {
    try {
      await writeJsonl(LOG_FILE, []);
      res.json({ ok: true, filePath: 'data/regimen-registro.jsonl' });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error vaciando archivo local',
      });
    }
  });

  // Radar Market Collection API (data/regimen-radar-ciclos.jsonl & data/regimen-radar.jsonl)
  app.get('/api/storage/radar', async (_req: Request, res: Response) => {
    try {
      const [cyclesRaw, rowsRaw] = await Promise.all([
        readJsonl<Record<string, unknown>>(RADAR_CYCLES_FILE),
        readJsonl<Record<string, unknown>>(RADAR_ROWS_FILE),
      ]);
      // Return newest first for UI display
      const cycles = [...cyclesRaw].reverse().slice(0, MAX_RADAR_CYCLES);
      const rows = [...rowsRaw].reverse().slice(0, MAX_RADAR_ROWS);
      res.json({
        ok: true,
        cyclesFilePath: 'data/regimen-radar-ciclos.jsonl',
        rowsFilePath: 'data/regimen-radar.jsonl',
        cycles,
        rows,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error leyendo archivos de radar',
      });
    }
  });

  app.post('/api/storage/radar', async (req: Request, res: Response) => {
    try {
      const body = req.body as { cycle?: unknown; rows?: unknown };
      if (!isValidRecord(body?.cycle) || !Array.isArray(body?.rows)) {
        res.status(400).json({ ok: false, error: 'Se requiere cycle y rows' });
        return;
      }
      const validRows = body.rows.filter(
        (r): r is Record<string, unknown> =>
          isValidRecord(r) && typeof r.scanId === 'string' && typeof r.instId === 'string'
      );

      await Promise.all([
        appendJsonl(RADAR_CYCLES_FILE, [body.cycle]),
        appendJsonl(RADAR_ROWS_FILE, validRows),
      ]);

      res.json({
        ok: true,
        cyclesFilePath: 'data/regimen-radar-ciclos.jsonl',
        rowsFilePath: 'data/regimen-radar.jsonl',
        appendedRows: validRows.length,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error guardando datos de radar',
      });
    }
  });

  app.delete('/api/storage/radar', async (_req: Request, res: Response) => {
    try {
      await Promise.all([
        writeJsonl(RADAR_CYCLES_FILE, []),
        writeJsonl(RADAR_ROWS_FILE, []),
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error vaciando archivos de radar',
      });
    }
  });

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`RÉGIMEN servidor local activo en http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Error iniciando servidor local:', err);
  process.exit(1);
});
