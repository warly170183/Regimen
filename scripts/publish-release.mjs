/**
 * Publica (o actualiza) la Release vX.Y.Z en GitHub con los ejecutables de release/.
 * Requiere haber ejecutado `npm run desktop` y subido la etiqueta (git push origin vX.Y.Z).
 *
 *   GITHUB_TOKEN=... node scripts/publish-release.mjs
 *
 * Si no hay GITHUB_TOKEN, usa la credencial de github.com que tenga guardada git.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = process.env.REGIMEN_REPO || 'warly170183/Regimen';
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const tag = `v${version}`;

function gitToken() {
  try {
    const out = execFileSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return out.match(/^password=(.+)$/m)?.[1];
  } catch {
    return undefined;
  }
}

const token = process.env.GITHUB_TOKEN || gitToken();
if (!token) {
  console.error('Falta GITHUB_TOKEN (y git no tiene credencial guardada para github.com)');
  process.exit(2);
}

const releaseDir = path.join(root, 'release');
const assets = [
  { file: path.join(releaseDir, `Regimen-${version}-win-x64.zip`), type: 'application/zip' },
  { file: path.join(releaseDir, `Regimen-${version}-portable.exe`), type: 'application/vnd.microsoft.portable-executable' },
];
for (const a of assets) {
  if (!fs.existsSync(a.file)) throw new Error(`Falta ${a.file}. Ejecuta primero: npm run desktop`);
}

const headers = {
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'X-GitHub-Api-Version': '2022-11-28',
};
async function api(route, init = {}) {
  const res = await fetch(`https://api.github.com/repos/${repo}${route}`, {
    ...init,
    headers: { ...headers, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`${init.method || 'GET'} ${route} → ${res.status} ${await res.text()}`);
  }
  return res;
}

if ((await api(`/git/ref/tags/${tag}`)).status === 404) {
  throw new Error(`La etiqueta ${tag} no está en GitHub; ejecuta: git push origin ${tag}`);
}

const name = `RÉGIMEN ${tag}`;
const body = [
  `RÉGIMEN ${tag}: clasificador de régimen de mercado cripto (OKX), módulo del ecosistema Titán.`,
  '',
  '### Descargas (Windows, sin instalación)',
  `- **\`${path.basename(assets[0].file)}\`**: descomprime y abre \`Regimen.exe\`. Arranque rápido.`,
  `- **\`${path.basename(assets[1].file)}\`**: un solo archivo; tarda unos segundos más en abrir.`,
  '',
  'Los datos (registro, radar, alertas, señales para Titán) se guardan en la carpeta `datos` junto al `.exe`.',
  'Para llevar la app a otro PC, copia la carpeta completa con `datos` incluida. Necesita internet para leer OKX.',
  '',
  'Uso decidido: solo orientación de tendencia; no es filtro de entradas (la validación A no aprobó).',
  'Titán la encuentra en `http://127.0.0.1:4320` (ver TITAN_INTEGRATION.md).',
].join('\n');

let release;
const existing = await api(`/releases/tags/${tag}`);
if (existing.status === 404) {
  release = await (
    await api('/releases', {
      method: 'POST',
      body: JSON.stringify({ tag_name: tag, name, body, draft: false, prerelease: false, make_latest: 'true' }),
    })
  ).json();
  console.log(`Release ${tag} creada`);
} else {
  release = await existing.json();
  await api(`/releases/${release.id}`, { method: 'PATCH', body: JSON.stringify({ name, body, make_latest: 'true' }) });
  console.log(`Release ${tag} actualizada`);
}

for (const a of assets) {
  const assetName = path.basename(a.file);
  const old = release.assets?.find((x) => x.name === assetName);
  if (old) await api(`/releases/assets/${old.id}`, { method: 'DELETE' });
  const data = fs.readFileSync(a.file);
  console.log(`Subiendo ${assetName} (${(data.length / 1048576).toFixed(1)} MB)…`);
  const res = await fetch(
    `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`,
    { method: 'POST', headers: { ...headers, 'Content-Type': a.type, 'Content-Length': String(data.length) }, body: data }
  );
  if (!res.ok) throw new Error(`Subida de ${assetName} → ${res.status} ${await res.text()}`);
}
console.log(`\nListo: ${release.html_url}`);
