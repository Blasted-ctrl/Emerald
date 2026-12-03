/**
 * Least-recently-used cache. `LruCache` is the real structure (a Map keeps
 * insertion order, so get/put are O(1)); `simulateLru` replays an access
 * sequence through it and records every hit, miss and eviction.
 */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error('Capacity must be a positive integer');
  }

  get size(): number {
    return this.map.size;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  /** Returns the value and marks the key most recently used. */
  get(key: K): V | undefined {
    if (!this.map.has(key)) return undefined;
    const v = this.map.get(key)!;
    this.map.delete(key);
    this.map.set(key, v);
    return v;
  }

  /** Inserts or refreshes; returns the evicted key when the cache was full. */
  put(key: K, value: V): { evicted: K | null } {
    if (this.map.has(key)) {
      this.map.delete(key);
      this.map.set(key, value);
      return { evicted: null };
    }
    let evicted: K | null = null;
    if (this.map.size >= this.capacity) {
      evicted = this.map.keys().next().value as K;
      this.map.delete(evicted);
    }
    this.map.set(key, value);
    return { evicted };
  }

  /** Keys from most to least recently used. */
  keys(): K[] {
    return [...this.map.keys()].reverse();
  }
}

export type LruEvent = {
  key: string;
  hit: boolean;
  evicted: string | null;
  /** Cache contents after the access, most recently used first. */
  cache: string[];
};

export type LruTrace = {
  capacity: number;
  events: LruEvent[];
  hits: number;
  misses: number;
  evictions: number;
};

export const MAX_LRU_ACCESSES = 40;

export function simulateLru(capacity: number, accesses: readonly string[]): LruTrace {
  if (accesses.length > MAX_LRU_ACCESSES) throw new Error(`At most ${MAX_LRU_ACCESSES} accesses`);
  const cache = new LruCache<string, true>(capacity);
  const events: LruEvent[] = [];
  let hits = 0;
  let evictions = 0;
  for (const key of accesses) {
    const hit = cache.get(key) !== undefined;
    let evicted: string | null = null;
    if (hit) hits++;
    else {
      evicted = cache.put(key, true).evicted;
      if (evicted != null) evictions++;
    }
    events.push({ key, hit, evicted, cache: cache.keys() });
  }
  return { capacity, events, hits, misses: accesses.length - hits, evictions };
}
