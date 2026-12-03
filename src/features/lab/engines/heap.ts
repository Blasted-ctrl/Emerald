import type { FitPolicy, HeapOperation } from '../schema';

/**
 * A contiguous heap of `size` bytes with no headers, alignment or growth.
 * Allocation places the block at the start of a free hole chosen by the
 * policy; freeing merges the hole with free neighbours at once. Mistakes
 * (freeing an unknown name, a double free, reusing a live name) are recorded
 * as error steps, not thrown, so the student can see them.
 */

export type HeapBlock = { start: number; size: number; /** null when free. */ name: string | null };

export type HeapStats = { free: number; largest: number; holes: number; /** 1 - largest / free; 0 when nothing is free. */ fragmentation: number };

export type HeapStepKind = 'alloc' | 'free' | 'failed' | 'error';

export type HeapStep = {
  /** Index of the operation, or -1 for the empty heap. */
  opIndex: number;
  kind: HeapStepKind;
  note: string;
  /** Address the block went to (alloc) or came from (free). */
  at: number | null;
  /** The whole heap in address order after the step. */
  blocks: HeapBlock[];
  stats: HeapStats;
};

export type HeapTrace = { steps: HeapStep[]; failed: number; errors: number; final: HeapStats };

export const POLICY_LABELS: Record<FitPolicy, string> = { first: 'First fit', next: 'Next fit', best: 'Best fit', worst: 'Worst fit' };

export function heapStats(blocks: readonly HeapBlock[]): HeapStats {
  const free = blocks.filter((b) => b.name == null);
  const total = free.reduce((s, b) => s + b.size, 0);
  const largest = free.reduce((m, b) => Math.max(m, b.size), 0);
  return { free: total, largest, holes: free.length, fragmentation: total ? 1 - largest / total : 0 };
}

function coalesce(blocks: HeapBlock[]): HeapBlock[] {
  const out: HeapBlock[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (last && last.name == null && b.name == null) out[out.length - 1] = { ...last, size: last.size + b.size };
    else out.push({ ...b });
  }
  return out;
}

/** Index of the free block a policy picks for `size` bytes, or -1. */
export function chooseHole(blocks: readonly HeapBlock[], size: number, policy: FitPolicy, rover = 0): number {
  const fits = blocks.map((b, i) => ({ b, i })).filter(({ b }) => b.name == null && b.size >= size);
  if (!fits.length) return -1;
  switch (policy) {
    case 'first':
      return fits[0]!.i;
    case 'best':
      return fits.reduce((m, x) => (x.b.size < m.b.size ? x : m)).i;
    case 'worst':
      return fits.reduce((m, x) => (x.b.size > m.b.size ? x : m)).i;
    case 'next': {
      // Resume at the hole containing or following the rover, then wrap around.
      const after = fits.find(({ b }) => b.start + b.size > rover);
      return (after ?? fits[0]!).i;
    }
  }
}

export function simulateHeap(size: number, policy: FitPolicy, operations: readonly HeapOperation[]): HeapTrace {
  let blocks: HeapBlock[] = [{ start: 0, size, name: null }];
  const live = new Set<string>();
  const freed = new Set<string>();
  let rover = 0;
  let failed = 0;
  let errors = 0;
  const steps: HeapStep[] = [{ opIndex: -1, kind: 'free', note: `Empty heap of ${size} bytes`, at: null, blocks, stats: heapStats(blocks) }];
  const push = (opIndex: number, kind: HeapStepKind, note: string, at: number | null) =>
    steps.push({ opIndex, kind, note, at, blocks, stats: heapStats(blocks) });

  operations.forEach((op, opIndex) => {
    if (op.op === 'alloc') {
      if (live.has(op.name)) {
        errors++;
        return push(opIndex, 'error', `${op.name} is still allocated; free it before reusing the name`, null);
      }
      const i = chooseHole(blocks, op.size, policy, rover);
      if (i < 0) {
        failed++;
        const s = heapStats(blocks);
        const why =
          s.free >= op.size
            ? `${s.free} bytes are free in total, but the largest hole is ${s.largest}: external fragmentation`
            : `only ${s.free} bytes are free`;
        return push(opIndex, 'failed', `alloc ${op.name} (${op.size}) fails: ${why}`, null);
      }
      const hole = blocks[i]!;
      const placed: HeapBlock = { start: hole.start, size: op.size, name: op.name };
      const rest: HeapBlock[] = hole.size > op.size ? [{ start: hole.start + op.size, size: hole.size - op.size, name: null }] : [];
      blocks = [...blocks.slice(0, i), placed, ...rest, ...blocks.slice(i + 1)];
      rover = hole.start + op.size;
      live.add(op.name);
      freed.delete(op.name);
      return push(opIndex, 'alloc', `${op.name} gets ${op.size} bytes at ${hole.start} (a ${hole.size}-byte hole)`, hole.start);
    }
    if (!live.has(op.name)) {
      errors++;
      return push(opIndex, 'error', freed.has(op.name) ? `${op.name} was already freed: a double free` : `No block named ${op.name} to free`, null);
    }
    const i = blocks.findIndex((b) => b.name === op.name);
    const at = blocks[i]!.start;
    blocks = coalesce(blocks.map((b, j) => (j === i ? { ...b, name: null } : b)));
    live.delete(op.name);
    freed.add(op.name);
    const hole = blocks.find((b) => b.name == null && b.start <= at && at < b.start + b.size)!;
    return push(opIndex, 'free', `Free ${op.name}: the hole at ${hole.start} is now ${hole.size} bytes`, at);
  });

  return { steps, failed, errors, final: heapStats(blocks) };
}

export function describeHeapOperation(op: HeapOperation): string {
  return op.op === 'alloc' ? `alloc ${op.name} ${op.size}` : `free ${op.name}`;
}
