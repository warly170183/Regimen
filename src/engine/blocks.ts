import { BLOCK_SIZE, BLOCK_WARMUP, TIMEFRAME_MAP } from '../config';
import type { Candle, Timeframe } from '../types';

export function blockOf(ts: number, tf: Timeframe): number {
  return Math.floor(Math.floor(ts / TIMEFRAME_MAP[tf].durationMs) / BLOCK_SIZE);
}

/** Instante desde el que se calcula un bloque (incluye el calentamiento). */
export function blockAnchorTs(block: number, tf: Timeframe): number {
  return (block * BLOCK_SIZE - BLOCK_WARMUP) * TIMEFRAME_MAP[tf].durationMs;
}

export interface BlockSegment {
  /** Posición del primer elemento del segmento dentro de las velas recibidas. */
  offset: number;
  /** Velas desde el ancla hasta el final del bloque. */
  candles: Candle[];
  /** Tramo [from, to) del segmento que pertenece al bloque. */
  from: number;
  to: number;
  /** El segmento arranca en la primera vela que existe del instrumento. */
  fromListing: boolean;
}

/**
 * Parte las velas cerradas (orden ascendente) en bloques. Un bloque cuyo ancla
 * no está cubierta se omite, salvo que las velas empiecen en la salida a cotización.
 */
export function splitBlocks(
  closed: readonly Candle[],
  tf: Timeframe,
  fromListing: boolean
): BlockSegment[] {
  const out: BlockSegment[] = [];
  let first = 0;
  let start = 0;
  while (first < closed.length) {
    const block = blockOf(closed[first].ts, tf);
    let end = first + 1;
    while (end < closed.length && blockOf(closed[end].ts, tf) === block) end++;

    const anchor = blockAnchorTs(block, tf);
    const covered = closed[0].ts <= anchor;
    if (covered || fromListing) {
      while (closed[start].ts < anchor) start++;
      out.push({
        offset: start,
        candles: closed.slice(start, end),
        from: first - start,
        to: end - start,
        fromListing: !covered,
      });
    }
    first = end;
  }
  return out;
}
