/**
 * Genera public/icon-512.png (icono de la app) sin dependencias: cuadrado oscuro redondeado
 * con cuatro barras de los colores de régimen (alcista, rango, transición, bajista).
 *   node scripts/make-icon.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = 512;
const px = Buffer.alloc(S * S * 4);

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BG = hex('#0b0f14');
const BORDER = hex('#1f2a37');
const bars = [
  { color: hex('#2fbf8f'), h: 0.62 },
  { color: hex('#8b98a9'), h: 0.38 },
  { color: hex('#e0a83a'), h: 0.5 },
  { color: hex('#e5534b'), h: 0.28 },
];

function inRounded(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    let c = null;
    if (inRounded(x, y, 16, 16, S - 17, S - 17, 96)) c = BORDER;
    if (inRounded(x, y, 28, 28, S - 29, S - 29, 86)) c = BG;
    if (c) {
      const barW = 64;
      const gap = 28;
      const total = bars.length * barW + (bars.length - 1) * gap;
      const left = (S - total) / 2;
      const base = 400;
      bars.forEach((b, i) => {
        const bx = left + i * (barW + gap);
        const top = base - b.h * 300;
        if (inRounded(x, y, bx, top, bx + barW, base, 14)) c = b.color;
      });
    }
    const o = (y * S + x) * 4;
    if (c) {
      px[o] = c[0];
      px[o + 1] = c[1];
      px[o + 2] = c[2];
      px[o + 3] = 255;
    }
  }
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(root, 'public', 'icon-512.png');
fs.writeFileSync(out, png);
console.log(`Icono escrito en ${path.relative(root, out)} (${png.length} bytes)`);
