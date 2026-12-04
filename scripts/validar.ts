/** `npm run validar`: descarga (con caché), simula y escribe data/validacion/informe.md */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_JUMP_LAMBDA, ENGINE_VERSION, TIMEFRAME_MAP } from '../src/config';
import { analyzeCandles } from '../src/engine/analyze';
import { blockAnchorTs, blockOf } from '../src/engine/blocks';
import { fetchHistoryCandles } from '../src/okx/rest';
import type { Candle, Timeframe } from '../src/types';
import {
  buildTrades, judge, SPLIT, stats, type Group, type Period, type Trade,
} from '../src/validation/filterTest';

const ASSETS = ['BTC', 'ETH', 'TRX', 'SUI'];
const PAIRS: Array<[Timeframe, Timeframe]> = [['15m', '1H'], ['1H', '4H']];
const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/validacion');

interface Cache { candles: Candle[]; complete: boolean; fromListing: boolean }

async function load(asset: string, tf: Timeframe): Promise<Cache> {
  const file = path.join(DIR, `${asset}-${tf}.json`);
  const need = blockAnchorTs(blockOf(SPLIT.start, tf), tf);
  let cache: Cache = { candles: [], complete: false, fromListing: false };
  try {
    cache = JSON.parse(await fs.readFile(file, 'utf-8')) as Cache;
  } catch {
    // Sin caché todavía
  }
  if (cache.complete) return cache;

  const pages: Candle[][] = [cache.candles];
  let oldest = cache.candles[0]?.ts ?? SPLIT.end;
  let count = 0;
  const persist = async (complete: boolean, fromListing: boolean) => {
    const candles = pages.slice().reverse().flat();
    cache = { candles, complete, fromListing };
    await fs.writeFile(file, JSON.stringify(cache));
  };
  while (oldest > need) {
    const page = await fetchHistoryCandles(`${asset}-USDT-SWAP`, tf, oldest, 300);
    if (page.length === 0) break;
    if (page[page.length - 1].ts >= oldest) throw new Error(`Paginación incoherente ${asset} ${tf}`);
    pages.push(page.filter((c) => c.confirm));
    oldest = page[0].ts;
    if (++count % 40 === 0) {
      await persist(false, false);
      console.log(`  ${asset} ${tf}: hasta ${new Date(oldest).toISOString().slice(0, 10)}`);
    }
  }
  await persist(true, oldest > need);
  return cache;
}

function gaps(candles: readonly Candle[], tf: Timeframe): number {
  const d = TIMEFRAME_MAP[tf].durationMs;
  let missing = 0;
  for (let i = 1; i < candles.length; i++) {
    missing += Math.round((candles[i].ts - candles[i - 1].ts) / d) - 1;
  }
  return missing;
}

const f = (v: number) => (Number.isFinite(v) ? (v >= 0 ? '+' : '') + v.toFixed(3) : '—');

async function main() {
  await fs.mkdir(DIR, { recursive: true });
  const out = [
    '# Validación A: el régimen como filtro',
    '',
    `Motor ${ENGINE_VERSION}. Exploración dic-2023 a nov-2025; reservado dic-2025 a nov-2026.`,
    'R neto = resultado con costes dividido por el riesgo (1,5 ATR).',
  ];
  const dataLines = ['', '## Datos'];

  for (const [entryTf, regimeTf] of PAIRS) {
    const trades: Trade[] = [];
    for (const asset of ASSETS) {
      console.log(`${asset} ${entryTf}/${regimeTf}`);
      const entry = await load(asset, entryTf);
      const higher = await load(asset, regimeTf);
      const analysis = analyzeCandles(higher.candles, {
        tf: regimeTf,
        jumpLambda: DEFAULT_JUMP_LAMBDA,
        includeHmm: false,
        fromListing: higher.fromListing,
      });
      for (const t of buildTrades(asset, entry.candles, entryTf, analysis.stateSeries, regimeTf)) {
        trades.push(t);
      }
      for (const [tf, c] of [[entryTf, entry], [regimeTf, higher]] as const) {
        const first = new Date(c.candles[0].ts).toISOString().slice(0, 10);
        const lastTs = c.candles[c.candles.length - 1].ts;
        dataLines.push(
          `- ${asset} ${tf}: ${c.candles.length} velas, ${first} a ${new Date(lastTs).toISOString().slice(0, 16)}, faltan ${gaps(c.candles, tf)}`
        );
      }
    }

    const v = judge(trades, ASSETS);
    out.push('', `## Entradas ${entryTf} con régimen ${regimeTf}: ${v.passed ? 'APRUEBA' : 'NO APRUEBA'}`, '');
    out.push(
      `- A favor menos en contra (reservado): ${f(v.diff)} R; IC 95 % [${f(v.ci[0])}, ${f(v.ci[1])}] — mínimo +0,10: ${v.checks.diferencia ? 'sí' : 'no'}; excluye cero: ${v.checks.intervalo ? 'sí' : 'no'}`,
      `- Por activo: ${v.perAsset.map((a) => `${a.asset} ${f(a.diff)}`).join(', ')} — 3 de 4 positivos: ${v.checks.activos ? 'sí' : 'no'}`,
      `- Exploración: ${f(v.exploration)} R — mismo signo positivo: ${v.checks.exploracion ? 'sí' : 'no'}`,
      '',
      '| Periodo | Grupo | Operaciones | R neto | R sin costes (info) | Largos R neto | Cortos R neto |',
      '|---|---|---|---|---|---|---|'
    );
    for (const period of ['reservado', 'exploracion'] as Period[]) {
      for (const group of ['favor', 'contra', 'rango', 'transicion'] as Group[]) {
        const g = trades.filter((t) => t.period === period && t.group === group);
        out.push(
          `| ${period} | ${group} | ${g.length} | ${f(stats(g).mean)} | ${f(stats(g, 'grossR').mean)} | ${f(stats(g.filter((t) => t.side === 1)).mean)} | ${f(stats(g.filter((t) => t.side === -1)).mean)} |`
        );
      }
    }
  }

  const report = [...out, ...new Set(dataLines), ''].join('\n');
  await fs.writeFile(path.join(DIR, 'informe.md'), report);
  console.log(`\n${report}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
