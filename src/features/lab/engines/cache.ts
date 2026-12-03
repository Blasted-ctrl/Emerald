import type { CachePolicy } from '../schema';
import { LruCache } from './lru';

/**
 * Set-associative cache over byte addresses. An address splits into
 * tag | set index | block offset; every access is a read that loads the
 * whole block on a miss. Misses are classified the textbook way (the "3 Cs"):
 * the first touch of a block is compulsory; a miss that a fully associative
 * LRU cache with the same number of lines would also take is capacity; the
 * rest are conflict misses caused by the mapping.
 */

export type CacheConfig = { lines: number; blockSize: number; ways: number; policy: CachePolicy };

export type CacheLine = { valid: boolean; tag: number; block: number };

export type MissKind = 'compulsory' | 'capacity' | 'conflict';

export type CacheEvent = {
  address: number;
  block: number;
  tag: number;
  index: number;
  offset: number;
  hit: boolean;
  /** null for a hit. */
  miss: MissKind | null;
  /** Way that was hit or filled. */
  way: number;
  /** Block number evicted to make room, or null. */
  evicted: number | null;
  /** Every set after the access: sets[index][way]. */
  sets: CacheLine[][];
};

export type CacheTrace = {
  config: CacheConfig;
  sets: number;
  offsetBits: number;
  indexBits: number;
  events: CacheEvent[];
  hits: number;
  misses: number;
  evictions: number;
  compulsory: number;
  capacity: number;
  conflict: number;
};

export const MAX_CACHE_ACCESSES = 40;

const log2 = (n: number) => Math.round(Math.log2(n));
const isPow2 = (n: number) => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;

export function cacheGeometry({ lines, blockSize, ways }: Pick<CacheConfig, 'lines' | 'blockSize' | 'ways'>) {
  if (!isPow2(lines) || !isPow2(blockSize) || !isPow2(ways) || ways > lines) throw new Error('lines, block size and ways must be powers of two with ways ≤ lines');
  const sets = lines / ways;
  return { sets, offsetBits: log2(blockSize), indexBits: log2(sets) };
}

/** Tag, set index and offset of a byte address. */
export function splitAddress(address: number, config: Pick<CacheConfig, 'lines' | 'blockSize' | 'ways'>) {
  const { sets } = cacheGeometry(config);
  const block = Math.floor(address / config.blockSize);
  return { block, tag: Math.floor(block / sets), index: block % sets, offset: address % config.blockSize };
}

export function simulateCache(config: CacheConfig, addresses: readonly number[]): CacheTrace {
  if (addresses.length > MAX_CACHE_ACCESSES) throw new Error(`At most ${MAX_CACHE_ACCESSES} accesses`);
  const { sets, offsetBits, indexBits } = cacheGeometry(config);
  const lines: CacheLine[][] = Array.from({ length: sets }, () => Array.from({ length: config.ways }, () => ({ valid: false, tag: 0, block: -1 })));
  // Per line: when it was loaded (FIFO) and last used (LRU), as access numbers.
  const loaded: number[][] = Array.from({ length: sets }, () => new Array<number>(config.ways).fill(-1));
  const used: number[][] = Array.from({ length: sets }, () => new Array<number>(config.ways).fill(-1));
  const seen = new Set<number>();
  const shadow = new LruCache<number, true>(config.lines);
  const events: CacheEvent[] = [];
  let hits = 0;
  let evictions = 0;
  let compulsory = 0;
  let capacity = 0;
  let conflict = 0;

  addresses.forEach((address, step) => {
    const block = Math.floor(address / config.blockSize);
    const index = block % sets;
    const tag = Math.floor(block / sets);
    const offset = address % config.blockSize;
    const set = lines[index]!;

    // The fully associative shadow decides capacity versus conflict.
    const shadowHit = shadow.get(block) !== undefined;
    if (!shadowHit) shadow.put(block, true);
    const firstTouch = !seen.has(block);
    seen.add(block);

    let way = set.findIndex((l) => l.valid && l.tag === tag);
    const hit = way >= 0;
    let evicted: number | null = null;
    let miss: MissKind | null = null;
    if (hit) {
      hits++;
      used[index]![way] = step;
    } else {
      miss = firstTouch ? 'compulsory' : shadowHit ? 'conflict' : 'capacity';
      if (miss === 'compulsory') compulsory++;
      else if (miss === 'capacity') capacity++;
      else conflict++;
      way = set.findIndex((l) => !l.valid);
      if (way < 0) {
        const age = config.policy === 'lru' ? used[index]! : loaded[index]!;
        way = 0;
        for (let w = 1; w < config.ways; w++) if (age[w]! < age[way]!) way = w;
        evicted = set[way]!.block;
        evictions++;
      }
      set[way] = { valid: true, tag, block };
      loaded[index]![way] = step;
      used[index]![way] = step;
    }
    events.push({ address, block, tag, index, offset, hit, miss, way, evicted, sets: lines.map((s) => s.map((l) => ({ ...l }))) });
  });

  return {
    config,
    sets,
    offsetBits,
    indexBits,
    events,
    hits,
    misses: addresses.length - hits,
    evictions,
    compulsory,
    capacity,
    conflict,
  };
}

/** Reads "0 4 0x40, 128" style lists: decimal or 0x hexadecimal, separated by spaces or commas. */
export function parseAddresses(text: string, max = MAX_CACHE_ACCESSES, limit = 65535): { ok: true; addresses: number[] } | { ok: false; error: string } {
  const parts = text.split(/[\s,]+/).filter((s) => s.length > 0);
  if (parts.length > max) return { ok: false, error: `At most ${max} addresses` };
  const out: number[] = [];
  for (const p of parts) {
    const n = /^0x[0-9a-f]+$/i.test(p) ? parseInt(p.slice(2), 16) : /^\d+$/.test(p) ? Number(p) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > limit) return { ok: false, error: `'${p}' is not an address from 0 to ${limit} (decimal or 0x hex)` };
    out.push(n);
  }
  return { ok: true, addresses: out };
}

/** Binary text of a value in a fixed number of bits ('' for zero bits). */
export function bits(value: number, width: number): string {
  return width <= 0 ? '' : value.toString(2).padStart(width, '0').slice(-width);
}
