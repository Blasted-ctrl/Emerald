import type { PagePolicy } from '../schema';

/**
 * Demand paging for one process with a single-level page table. Every page
 * starts on disk. A virtual address splits into a page number (VPN) and an
 * offset; on a fault the page is loaded into a free frame (the lowest
 * numbered one) or into a victim's frame chosen by the policy:
 * FIFO evicts the page loaded longest ago, LRU the page used longest ago,
 * OPT (Belady's optimal) the page whose next use is furthest in the future
 * (never used again counts as infinitely far; ties go to the lowest frame).
 */

export type PagingConfig = { frames: number; pageSize: number; policy: PagePolicy };

export type PagingEvent = {
  address: number;
  vpn: number;
  offset: number;
  fault: boolean;
  frame: number;
  physical: number;
  /** VPN evicted to make room, or null. */
  evicted: number | null;
  /** Contents of each frame after the access: a VPN or null when free. */
  frames: (number | null)[];
  /** Resident pages, VPN to frame, sorted by VPN. */
  pageTable: { vpn: number; frame: number }[];
};

export type PagingTrace = {
  config: PagingConfig;
  events: PagingEvent[];
  faults: number;
  hits: number;
  evictions: number;
};

export const MAX_PAGE_REFERENCES = 40;

export function splitVirtual(address: number, pageSize: number): { vpn: number; offset: number } {
  return { vpn: Math.floor(address / pageSize), offset: address % pageSize };
}

/** Runs a reference string of virtual addresses. Pass pageSize 1 to use page numbers directly. */
export function simulatePaging(config: PagingConfig, addresses: readonly number[]): PagingTrace {
  if (addresses.length > MAX_PAGE_REFERENCES * 4) throw new Error('Too many references');
  if (!Number.isInteger(config.frames) || config.frames < 1) throw new Error('Need at least one frame');
  const vpns = addresses.map((a) => Math.floor(a / config.pageSize));
  const frames: (number | null)[] = new Array<number | null>(config.frames).fill(null);
  const loadedAt: number[] = new Array<number>(config.frames).fill(-1);
  const usedAt: number[] = new Array<number>(config.frames).fill(-1);
  const events: PagingEvent[] = [];
  let faults = 0;
  let evictions = 0;

  const nextUse = (vpn: number, after: number) => {
    for (let k = after + 1; k < vpns.length; k++) if (vpns[k] === vpn) return k;
    return Infinity;
  };

  addresses.forEach((address, step) => {
    const vpn = vpns[step]!;
    const offset = address % config.pageSize;
    let frame = frames.indexOf(vpn);
    const fault = frame < 0;
    let evicted: number | null = null;
    if (fault) {
      faults++;
      frame = frames.indexOf(null);
      if (frame < 0) {
        frame = 0;
        if (config.policy === 'opt') {
          let far = -1;
          frames.forEach((v, f) => {
            const n = nextUse(v!, step);
            if (n > far) {
              far = n;
              frame = f;
            }
          });
        } else {
          const age = config.policy === 'lru' ? usedAt : loadedAt;
          for (let f = 1; f < config.frames; f++) if (age[f]! < age[frame]!) frame = f;
        }
        evicted = frames[frame]!;
        evictions++;
      }
      frames[frame] = vpn;
      loadedAt[frame] = step;
    }
    usedAt[frame] = step;
    const pageTable = frames
      .map((v, f) => (v == null ? null : { vpn: v, frame: f }))
      .filter((e): e is { vpn: number; frame: number } => e != null)
      .sort((a, b) => a.vpn - b.vpn);
    events.push({ address, vpn, offset, fault, frame, physical: frame * config.pageSize + offset, evicted, frames: frames.slice(), pageTable });
  });

  return { config, events, faults, hits: addresses.length - faults, evictions };
}

/** Page faults for a page-number reference string (no addresses), for quick comparisons. */
export function countFaults(policy: PagePolicy, frames: number, pages: readonly number[]): number {
  return simulatePaging({ frames, pageSize: 1, policy }, pages).faults;
}
