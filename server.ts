import express, { type Request, type Response } from 'express';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import type { Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAlertStore } from './server/alertStore.ts';
import { createLogStore } from './server/logStore.ts';
import { createRadarStore } from './server/radarStore.ts';
import { createTitanService } from './server/titanSignals.ts';
import { ENGINE_VERSION } from './src/config.ts';
import type { CollectedScanCycle } from './src/types.ts';

export const APP_ID = 'regimen';
export const APP_VERSION = '1.2.0';
export const TITAN_PROTOCOL = 'titan-bridge-v1';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Todos los datos viven en <raíz de datos>/data. Por defecto la raíz es la carpeta del
// proyecto; la app de escritorio apunta REGIMEN_DATA_DIR a la carpeta `datos/` junto al .exe,
// así la carpeta completa se puede llevar a otro PC sin perder nada.
const DATA_ROOT = process.env.REGIMEN_DATA_DIR ? path.resolve(process.env.REGIMEN_DATA_DIR) : __dirname;
const DATA_DIR = path.resolve(DATA_ROOT, 'data');
const DIST_DIR = process.env.REGIMEN_DIST_DIR
  ? path.resolve(process.env.REGIMEN_DIST_DIR)
  : path.resolve(__dirname, 'dist');
const RUNTIME_FILE = path.join(DATA_DIR, 'runtime.json');
const ALERTS_FILE = path.join(DATA_DIR, 'alertas.json');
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

export interface StartOptions {
  host?: string;
  port?: number;
  /** Si el puerto está ocupado, prueba los 10 siguientes. */
  allowPortFallback?: boolean;
}

export interface RunningServer {
  url: string;
  port: number;
  dataDir: string;
  close: () => Promise<void>;
}

function listen(app: express.Express, port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host);
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

export async function startServer(options: StartOptions = {}): Promise<RunningServer> {
  await ensureDataDir();

  const app = express();
  const host = options.host || process.env.HOST || DEFAULT_HOST;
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

  // Historial de alertas y preferencias (data/alertas.json)
  const alertStore = createAlertStore(ALERTS_FILE);
  const alertRoute =
    (action: (req: Request) => Promise<object>) => async (req: Request, res: Response) => {
      try {
        res.json({ ok: true, filePath: 'data/alertas.json', ...(await action(req)) });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Error en el archivo de alertas',
        });
      }
    };
  app.get('/api/storage/alerts', alertRoute(() => alertStore.read()));
  app.put(
    '/api/storage/alerts',
    alertRoute((req) => alertStore.write((req.body ?? {}) as { alerts?: unknown; prefs?: unknown }))
  );
  app.delete('/api/storage/alerts', alertRoute(() => alertStore.clearAlerts()));

  // Comprobación de vida para Titán
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      appId: APP_ID,
      version: APP_VERSION,
      engineVersion: ENGINE_VERSION,
      protocol: TITAN_PROTOCOL,
    });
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
    app.use(express.static(DIST_DIR));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  const basePort = options.port ?? Number(process.env.PORT || 3000);
  const attempts = options.allowPortFallback ? 10 : 1;
  let server: Server | null = null;
  let port = basePort;
  for (let i = 0; i < attempts && !server; i++) {
    port = basePort + i;
    try {
      server = await listen(app, port, host);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE' || i === attempts - 1) throw err;
    }
  }
  if (!server) throw new Error('No se pudo abrir el servidor');

  const shownHost = localOnly ? (host === DEFAULT_HOST ? '127.0.0.1' : 'localhost') : host;
  const url = `http://${shownHost}:${port}`;
  console.log(`RÉGIMEN activo en ${url}`);
  if (!localOnly) {
    console.warn('AVISO: HOST abre el servidor a otros equipos sin ningún control de acceso.');
  }

  // Titán puede descubrir la dirección real leyendo data/runtime.json
  await fs.writeFile(
    RUNTIME_FILE,
    JSON.stringify(
      {
        appId: APP_ID,
        protocol: TITAN_PROTOCOL,
        version: APP_VERSION,
        engineVersion: ENGINE_VERSION,
        url,
        port,
        pid: process.pid,
        startedAt: new Date().toISOString(),
        health: `${url}/api/health`,
        signals: `${url}/api/titan/senales`,
      },
      null,
      2
    ),
    'utf-8'
  );

  const stopTitan = titan.start();
  const running = server;
  return {
    url,
    port,
    dataDir: DATA_DIR,
    close: async () => {
      stopTitan();
      await new Promise<void>((resolve) => running.close(() => resolve()));
      try {
        fsSync.rmSync(RUNTIME_FILE, { force: true });
      } catch {
        // sin importancia
      }
    },
  };
}

function sameFileUrl(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

// Arranque directo (npm start / npm run dev). La app de escritorio importa este módulo
// y llama a startServer() ella misma.
const isDirectRun =
  process.env.REGIMEN_EMBEDDED !== '1' &&
  process.argv[1] !== undefined &&
  sameFileUrl(pathToFileURL(path.resolve(process.argv[1])).href, import.meta.url);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Error iniciando servidor local:', err);
    process.exit(1);
  });
}
