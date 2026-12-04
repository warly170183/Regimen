import express, { type Request, type Response } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogStore } from './server/logStore.ts';
import { createRadarStore } from './server/radarStore.ts';
import { createTitanService } from './server/titanSignals.ts';
import type { CollectedScanCycle } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const LOG_FILE = path.join(DATA_DIR, 'regimen-registro.jsonl');
// Los archivos antiguos del radar (sin hora de vela) se conservan y no se tocan
const RADAR_CYCLES_FILE = path.join(DATA_DIR, 'regimen-radar-v2-ciclos.jsonl');
const RADAR_ROWS_FILE = path.join(DATA_DIR, 'regimen-radar-v2.jsonl');

const TITAN_FILE = path.join(DATA_DIR, 'titan-senales.jsonl');

const MAX_RADAR_CYCLES = 500;
const MAX_RADAR_ROWS = 12000;

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

function isValidRecord(obj: unknown): obj is Record<string, unknown> {
  return typeof obj === 'object' && obj !== null && !Array.isArray(obj);
}

// Por defecto solo se atiende al propio ordenador
const DEFAULT_HOST = '127.0.0.1';
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_NAMES.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

async function startServer() {
  await ensureDataDir();

  const app = express();
  const host = process.env.HOST || DEFAULT_HOST;
  const localOnly = host === DEFAULT_HOST || host === 'localhost' || host === '::1';

  // Rechaza Host u Origin ajenos: evita que otra web use el navegador para llegar al servidor
  if (localOnly) {
    app.use((req, res, next) => {
      const { host: hostHeader, origin } = req.headers;
      const hostOk = hostHeader !== undefined && isLocalUrl(`http://${hostHeader}`);
      const originOk = origin === undefined || isLocalUrl(origin);
      if (!hostOk || !originOk) {
        res.status(403).json({ ok: false, error: 'Solo se admiten peticiones locales' });
        return;
      }
      next();
    });
  }
  app.use(express.json({ limit: '5mb' }));

  // Live Log API (data/regimen-registro.jsonl)
  const logStore = createLogStore(LOG_FILE);
  const logRoute =
    (action: (req: Request) => Promise<object>) => async (req: Request, res: Response) => {
      try {
        res.json({ ok: true, filePath: 'data/regimen-registro.jsonl', ...(await action(req)) });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Error en el archivo del registro',
        });
      }
    };

  app.get('/api/storage/log', logRoute(() => logStore.read()));

  app.post('/api/storage/log', async (req: Request, res: Response) => {
    const body = req.body as { entries?: unknown };
    const entries = body?.entries;
    if (!Array.isArray(entries)) {
      res.status(400).json({ ok: false, error: 'Se requiere un arreglo entries' });
      return;
    }
    await logRoute(() => logStore.append(entries))(req, res);
  });

  app.post(
    '/api/storage/log/tamper-check',
    logRoute(async () => ({ result: await logStore.simulateTamper() }))
  );

  app.delete('/api/storage/log', logRoute(() => logStore.clear()));

  const radarStore = createRadarStore(RADAR_ROWS_FILE, RADAR_CYCLES_FILE);

  // Radar Market Collection API (data/regimen-radar-v2-ciclos.jsonl & data/regimen-radar-v2.jsonl)
  app.get('/api/storage/radar', async (_req: Request, res: Response) => {
    try {
      const { cycles: cyclesRaw, rows: rowsRaw } = await radarStore.read();
      // Return newest first for UI display
      const cycles = [...cyclesRaw].reverse().slice(0, MAX_RADAR_CYCLES);
      const rows = [...rowsRaw].reverse().slice(0, MAX_RADAR_ROWS);
      res.json({
        ok: true,
        cyclesFilePath: 'data/regimen-radar-v2-ciclos.jsonl',
        rowsFilePath: 'data/regimen-radar-v2.jsonl',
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
      const added = await radarStore.append(body.cycle as unknown as CollectedScanCycle, body.rows);

      res.json({
        ok: true,
        cyclesFilePath: 'data/regimen-radar-v2-ciclos.jsonl',
        rowsFilePath: 'data/regimen-radar-v2.jsonl',
        added,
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
      await radarStore.clear();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error vaciando archivos de radar',
      });
    }
  });

  // Señales para Titán: última señal de cada activo y temporalidad
  const titan = createTitanService(TITAN_FILE);
  app.get('/api/titan/senales', async (_req: Request, res: Response) => {
    try {
      res.json({ ok: true, filePath: 'data/titan-senales.jsonl', ...(await titan.snapshot()) });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error leyendo las señales',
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
  app.listen(port, host, () => {
    console.log(`RÉGIMEN activo en http://${localOnly ? 'localhost' : host}:${port}`);
    if (!localOnly) {
      console.warn('AVISO: HOST abre el servidor a otros equipos sin ningún control de acceso.');
    }
    titan.start();
  });
}

startServer().catch((err) => {
  console.error('Error iniciando servidor local:', err);
  process.exit(1);
});
