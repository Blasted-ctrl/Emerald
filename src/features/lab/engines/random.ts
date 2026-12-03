/**
 * Small seeded pseudo-random generator (mulberry32). Deterministic for a
 * given seed, so sampled checks and shuffles repeat exactly between runs.
 * Not suitable for anything security related.
 */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integers in [min, max], deterministic for a seed. */
export function seededInts(count: number, min: number, max: number, seed: number): number[] {
  const rnd = seededRandom(seed);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(min + Math.floor(rnd() * (max - min + 1)));
  return out;
}
