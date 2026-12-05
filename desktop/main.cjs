/**
 * RÉGIMEN — proceso principal de Electron.
 *
 * Arranca el servidor local de RÉGIMEN dentro de este mismo proceso (registro, radar, alertas
 * y señales para Titán) y abre la interfaz en una ventana. Todos los datos se guardan en la
 * carpeta `datos/` junto a Regimen.exe, de modo que la carpeta completa se puede mover a otro
 * PC o a un USB sin perder nada.
 */
const { app, BrowserWindow, dialog, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DEFAULT_PORT = 4320; // puerto fijo para que Titán sepa dónde encontrar RÉGIMEN

// --- Rutas -----------------------------------------------------------------------------
const exeDir = app.isPackaged
  ? process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath)
  : path.resolve(__dirname, '..');
// Empaquetado: <carpeta del exe>/datos. En desarrollo: la raíz del repo (usa ./data).
const dataRoot = app.isPackaged ? path.join(exeDir, 'datos') : exeDir;
fs.mkdirSync(path.join(dataRoot, 'data'), { recursive: true });

// El perfil de Chromium (localStorage incluido) también se queda dentro de la carpeta.
app.setPath('userData', path.join(dataRoot, 'chromium'));

function firstExisting(candidates) {
  return candidates.find((p) => fs.existsSync(p));
}

const serverEntry = firstExisting([
  path.join(__dirname, 'server.mjs'), // app empaquetada
  path.resolve(__dirname, '..', 'build', 'desktop-app', 'server.mjs'), // desarrollo
]);
const distDir = firstExisting([path.join(__dirname, 'dist'), path.resolve(__dirname, '..', 'dist')]);

// --- Instancia única -------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let mainWindow = null;
  let running = null;

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  async function bootServer() {
    if (!serverEntry || !distDir) {
      throw new Error('Faltan server.mjs o dist/. Ejecuta "npm run desktop" para generar la app.');
    }
    process.env.REGIMEN_EMBEDDED = '1';
    process.env.NODE_ENV = 'production';
    process.env.REGIMEN_DATA_DIR = dataRoot;
    process.env.REGIMEN_DIST_DIR = distDir;
    const mod = await import(pathToFileURL(serverEntry).href);
    const port = Number(process.env.REGIMEN_PORT || DEFAULT_PORT);
    return mod.startServer({ host: '127.0.0.1', port, allowPortFallback: true });
  }

  function createWindow(url) {
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 920,
      minWidth: 1024,
      minHeight: 700,
      title: 'RÉGIMEN — Clasificador de régimen de mercado',
      autoHideMenuBar: true,
      backgroundColor: '#0b0f14',
      icon: firstExisting([path.join(distDir, 'icon-512.png')]),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    // Los enlaces externos se abren en el navegador del sistema, nunca dentro de la app.
    mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
      if (!target.startsWith(url)) void shell.openExternal(target);
      return { action: target.startsWith(url) ? 'allow' : 'deny' };
    });

    void mainWindow.loadURL(url);
    mainWindow.on('closed', () => {
      mainWindow = null;
    });
  }

  app.whenReady().then(async () => {
    try {
      await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] });
      running = await bootServer();
      createWindow(running.url);
    } catch (err) {
      dialog.showErrorBox('RÉGIMEN no pudo arrancar', err instanceof Error ? err.stack || err.message : String(err));
      app.quit();
    }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && running) createWindow(running.url);
    });
  });

  let closing = false;
  app.on('window-all-closed', async () => {
    if (closing) return;
    closing = true;
    if (running) {
      try {
        await running.close();
      } catch {
        // cerrar igualmente
      }
    }
    app.quit();
  });
}
