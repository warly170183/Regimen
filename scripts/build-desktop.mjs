/**
 * Genera la app de escritorio portable de RÉGIMEN para Windows.
 *
 *   node scripts/build-desktop.mjs            → prepara build/desktop-app y empaqueta con electron-builder
 *   node scripts/build-desktop.mjs --stage    → solo prepara build/desktop-app (para `npm run desktop:dev`)
 *
 * Requiere haber ejecutado antes `npm run build` (carpeta dist/).
 * Resultado: release/Regimen-<versión>-win-x64/Regimen.exe y release/Regimen-<versión>-win-x64.zip
 */
import { execFileSync } from 'child_process';
import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stageDir = path.join(root, 'build', 'desktop-app');
const releaseDir = path.join(root, 'release');
const stageOnly = process.argv.includes('--stage');

const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = rootPkg.version;
const electronVersion = JSON.parse(
  fs.readFileSync(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')
).version;

const distDir = path.join(root, 'dist');
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('Falta dist/. Ejecuta primero: npm run build');
  process.exit(1);
}

// 1) Carpeta de staging limpia
fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

// 2) Servidor empaquetado en un único archivo ESM (sin node_modules en la app final)
await esbuild.build({
  entryPoints: [path.join(root, 'server.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: path.join(stageDir, 'server.mjs'),
  external: ['vite'], // solo se usa en modo desarrollo
  banner: {
    js: "import { createRequire as __regimenCreateRequire } from 'module'; const require = __regimenCreateRequire(import.meta.url);",
  },
  logLevel: 'warning',
});

// 3) Interfaz compilada y proceso principal
fs.cpSync(distDir, path.join(stageDir, 'dist'), { recursive: true });
fs.copyFileSync(path.join(root, 'desktop', 'main.cjs'), path.join(stageDir, 'main.cjs'));
fs.writeFileSync(
  path.join(stageDir, 'package.json'),
  JSON.stringify(
    {
      name: 'regimen',
      productName: 'Regimen',
      version,
      description: 'RÉGIMEN — clasificador de régimen de mercado cripto, módulo del ecosistema Titán',
      author: 'Warly',
      main: 'main.cjs',
      private: true,
    },
    null,
    2
  )
);
console.log(`Staging listo en ${path.relative(root, stageDir)} (Electron ${electronVersion}).`);
if (stageOnly) process.exit(0);

// 4) Empaquetado con electron-builder (carpeta autocontenida + zip)
const builderConfig = {
  appId: 'com.titan.regimen',
  productName: 'Regimen',
  electronVersion,
  asar: false,
  directories: { app: stageDir, output: path.join(releaseDir, '_builder') },
  // El servidor ya va empaquetado en server.mjs: no hace falta ningún node_modules en la app.
  files: ['**/*', '!node_modules{,/**}'],
  npmRebuild: false,
  win: {
    // dir: carpeta autocontenida (arranque rápido). portable: un único .exe independiente.
    target: [
      { target: 'dir', arch: ['x64'] },
      { target: 'portable', arch: ['x64'] },
    ],
    icon: path.join(stageDir, 'dist', 'icon-512.png'),
  },
  portable: { artifactName: 'Regimen-${version}-portable.exe' },
};
const configPath = path.join(root, 'build', 'electron-builder.json');
fs.writeFileSync(configPath, JSON.stringify(builderConfig, null, 2));

const builderCli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
execFileSync(process.execPath, [builderCli, '--win', '--x64', '--config', configPath], {
  cwd: root,
  stdio: 'inherit',
});

// 5) Renombrar a una carpeta con versión y comprimir para moverla de PC
const unpacked = path.join(releaseDir, '_builder', 'win-unpacked');
const finalName = `Regimen-${version}-win-x64`;
const finalDir = path.join(releaseDir, finalName);
fs.rmSync(finalDir, { recursive: true, force: true });
// El antivirus suele bloquear unos segundos la carpeta con el .exe recién creado (EPERM/EBUSY):
// reintentar y, como último recurso, copiar en vez de renombrar.
let moved = false;
for (let attempt = 0; attempt < 15 && !moved; attempt++) {
  try {
    fs.renameSync(unpacked, finalDir);
    moved = true;
  } catch (err) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
    await new Promise((r) => setTimeout(r, 2000));
  }
}
if (!moved) fs.cpSync(unpacked, finalDir, { recursive: true });
fs.writeFileSync(
  path.join(finalDir, 'LEEME.txt'),
  [
    `RÉGIMEN ${version} — app portable`,
    '',
    '1. Ejecuta Regimen.exe (no necesita instalación ni Node.js). Necesita internet para leer OKX.',
    '2. Todos tus datos se guardan en la carpeta "datos" que se crea aquí al primer arranque',
    '   (registro, radar, alertas y señales para Titán en datos\data).',
    '3. Para llevar RÉGIMEN a otro PC, copia ESTA CARPETA COMPLETA (incluida "datos").',
    '   Con el .exe de un solo archivo (portable), "datos" se crea junto a ese .exe.',
    '4. Titán encuentra RÉGIMEN en http://127.0.0.1:4320 (o lee datos\data\runtime.json).',
    '',
  ].join('\r\n')
);
// Ejecutable de un solo archivo: se saca de _builder antes de borrarlo
const portableName = `Regimen-${version}-portable.exe`;
const portableSrc = path.join(releaseDir, '_builder', portableName);
const portableDest = path.join(releaseDir, portableName);
if (fs.existsSync(portableSrc)) {
  fs.rmSync(portableDest, { force: true });
  fs.copyFileSync(portableSrc, portableDest);
}
fs.rmSync(path.join(releaseDir, '_builder'), { recursive: true, force: true });

const zipPath = path.join(releaseDir, `${finalName}.zip`);
fs.rmSync(zipPath, { force: true });
// tar.exe (bsdtar, incluido en Windows 10+) crea zips mucho más rápido que Compress-Archive.
const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
execFileSync(tarExe, ['-a', '-c', '-f', zipPath, '-C', releaseDir, finalName], { stdio: 'inherit' });
console.log(
  `\nListo:\n  ${path.relative(root, portableDest)}   (un solo archivo)\n  ${path.relative(root, finalDir)}\\Regimen.exe\n  ${path.relative(root, zipPath)}`
);
