/**
 * Sorting and searching algorithms that record every comparison and every
 * change to the array. Each step can be applied and undone, so a player can
 * move through the trace forwards and backwards without recomputing it.
 */

export type SortAlgorithm = 'bubble' | 'insertion' | 'merge' | 'quick';
export type SearchAlgorithm = 'linear-search' | 'binary-search';
export type ArrayAlgorithm = SortAlgorithm | SearchAlgorithm;

export type ArrayStep =
  /** `values` is set when the compared values are not (only) in the array, as in merge sort. */
  | { type: 'compare'; i: number; j: number; values?: [number, number] }
  | { type: 'swap'; i: number; j: number }
  /** Merge sort writes from its auxiliary buffer; `prev` makes it undoable. */
  | { type: 'write'; i: number; value: number; prev: number }
  /** Index i is in its final sorted position. */
  | { type: 'settle'; i: number }
  /** Quicksort pivot choice. */
  | { type: 'pivot'; i: number }
  /** Search window [lo, hi] and the probed index. */
  | { type: 'probe'; lo: number; hi: number; mid: number }
  | { type: 'found'; i: number }
  | { type: 'missing' };

export type ArrayTrace = {
  algorithm: ArrayAlgorithm;
  initial: number[];
  steps: ArrayStep[];
  final: number[];
  stats: { comparisons: number; swaps: number; writes: number };
  /** Searches only: index of the target, or -1. */
  foundAt?: number;
};

export const ALGORITHM_LABELS: Record<ArrayAlgorithm, string> = {
  bubble: 'Bubble sort',
  insertion: 'Insertion sort',
  merge: 'Merge sort',
  quick: 'Quicksort',
  'linear-search': 'Linear search',
  'binary-search': 'Binary search',
};

export const MAX_ARRAY_LENGTH = 32;

export function applyStep(arr: number[], step: ArrayStep): void {
  if (step.type === 'swap') {
    const t = arr[step.i]!;
    arr[step.i] = arr[step.j]!;
    arr[step.j] = t;
  } else if (step.type === 'write') {
    arr[step.i] = step.value;
  }
}

export function undoStep(arr: number[], step: ArrayStep): void {
  if (step.type === 'swap') applyStep(arr, step);
  else if (step.type === 'write') arr[step.i] = step.prev;
}

/** Array contents after the first `k` steps. */
export function arrayAt(trace: ArrayTrace, k: number): number[] {
  const arr = trace.initial.slice();
  const n = Math.max(0, Math.min(k, trace.steps.length));
  for (let s = 0; s < n; s++) applyStep(arr, trace.steps[s]!);
  return arr;
}

/** Indices settled (known final) after the first `k` steps. */
export function settledAt(trace: ArrayTrace, k: number): Set<number> {
  const out = new Set<number>();
  for (let s = 0; s < Math.min(k, trace.steps.length); s++) {
    const st = trace.steps[s]!;
    if (st.type === 'settle') out.add(st.i);
  }
  return out;
}

class Recorder {
  readonly steps: ArrayStep[] = [];
  readonly stats = { comparisons: 0, swaps: 0, writes: 0 };
  constructor(readonly arr: number[]) {}
  /** Records a comparison and returns arr[i] > arr[j]. */
  greater(i: number, j: number): boolean {
    this.steps.push({ type: 'compare', i, j });
    this.stats.comparisons++;
    return this.arr[i]! > this.arr[j]!;
  }
  swap(i: number, j: number): void {
    if (i === j) return;
    const step: ArrayStep = { type: 'swap', i, j };
    applyStep(this.arr, step);
    this.steps.push(step);
    this.stats.swaps++;
  }
  write(i: number, value: number): void {
    const step: ArrayStep = { type: 'write', i, value, prev: this.arr[i]! };
    applyStep(this.arr, step);
    this.steps.push(step);
    this.stats.writes++;
  }
  settle(i: number): void {
    this.steps.push({ type: 'settle', i });
  }
}

function bubble(r: Recorder): void {
  const n = r.arr.length;
  for (let end = n - 1; end > 0; end--) {
    let swapped = false;
    for (let j = 0; j < end; j++) {
      if (r.greater(j, j + 1)) {
        r.swap(j, j + 1);
        swapped = true;
      }
    }
    r.settle(end);
    if (!swapped) {
      for (let k = end - 1; k >= 0; k--) r.settle(k);
      return;
    }
  }
  if (n) r.settle(0);
}

function insertion(r: Recorder): void {
  const n = r.arr.length;
  for (let i = 1; i < n; i++) {
    for (let j = i; j > 0 && r.greater(j - 1, j); j--) r.swap(j - 1, j);
  }
  for (let i = 0; i < n; i++) r.settle(i);
}

function merge(r: Recorder): void {
  const sort = (lo: number, hi: number) => {
    if (hi - lo < 1) return;
    const mid = (lo + hi) >> 1;
    sort(lo, mid);
    sort(mid + 1, hi);
    const left = r.arr.slice(lo, mid + 1);
    const right = r.arr.slice(mid + 1, hi + 1);
    let a = 0;
    let b = 0;
    let k = lo;
    while (a < left.length && b < right.length) {
      // Highlights the destination slot and the head of the right run (not yet
      // overwritten); the left head lives in the buffer, so carry the values.
      r.steps.push({ type: 'compare', i: k, j: mid + 1 + b, values: [left[a]!, right[b]!] });
      r.stats.comparisons++;
      if (left[a]! <= right[b]!) r.write(k++, left[a++]!);
      else r.write(k++, right[b++]!);
    }
    while (a < left.length) r.write(k++, left[a++]!);
    while (b < right.length) r.write(k++, right[b++]!);
  };
  sort(0, r.arr.length - 1);
  for (let i = 0; i < r.arr.length; i++) r.settle(i);
}

/** Lomuto partition with the last element as pivot: deterministic, quadratic on sorted input. */
function quick(r: Recorder): void {
  const sort = (lo: number, hi: number) => {
    if (lo > hi) return;
    if (lo === hi) {
      r.settle(lo);
      return;
    }
    r.steps.push({ type: 'pivot', i: hi });
    let i = lo;
    for (let j = lo; j < hi; j++) {
      if (!r.greater(j, hi)) {
        r.swap(i, j);
        i++;
      }
    }
    r.swap(i, hi);
    r.settle(i);
    sort(lo, i - 1);
    sort(i + 1, hi);
  };
  sort(0, r.arr.length - 1);
}

export function sortTrace(algorithm: SortAlgorithm, values: readonly number[]): ArrayTrace {
  if (values.length > MAX_ARRAY_LENGTH) throw new Error(`At most ${MAX_ARRAY_LENGTH} values`);
  const r = new Recorder(values.slice());
  ({ bubble, insertion, merge, quick })[algorithm](r);
  return { algorithm, initial: values.slice(), steps: r.steps, final: r.arr.slice(), stats: { ...r.stats } };
}

export function searchTrace(algorithm: SearchAlgorithm, values: readonly number[], target: number): ArrayTrace {
  if (values.length > MAX_ARRAY_LENGTH) throw new Error(`At most ${MAX_ARRAY_LENGTH} values`);
  // Binary search needs sorted input; the trace starts from the sorted array.
  const arr = algorithm === 'binary-search' ? values.slice().sort((a, b) => a - b) : values.slice();
  const steps: ArrayStep[] = [];
  let comparisons = 0;
  let foundAt = -1;
  if (algorithm === 'linear-search') {
    for (let i = 0; i < arr.length; i++) {
      steps.push({ type: 'probe', lo: i, hi: arr.length - 1, mid: i });
      comparisons++;
      if (arr[i] === target) {
        foundAt = i;
        break;
      }
    }
  } else {
    let lo = 0;
    let hi = arr.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      steps.push({ type: 'probe', lo, hi, mid });
      comparisons++;
      if (arr[mid] === target) {
        foundAt = mid;
        break;
      }
      if (arr[mid]! < target) lo = mid + 1;
      else hi = mid - 1;
    }
  }
  steps.push(foundAt >= 0 ? { type: 'found', i: foundAt } : { type: 'missing' });
  return { algorithm, initial: arr.slice(), steps, final: arr, stats: { comparisons, swaps: 0, writes: 0 }, foundAt };
}

export function arrayTrace(algorithm: ArrayAlgorithm, values: readonly number[], target = 0): ArrayTrace {
  return algorithm === 'linear-search' || algorithm === 'binary-search'
    ? searchTrace(algorithm, values, target)
    : sortTrace(algorithm, values);
}

/** Number of pairs i < j with a[i] > a[j]; equals the swaps of bubble and insertion sort. */
export function countInversions(values: readonly number[]): number {
  let n = 0;
  for (let i = 0; i < values.length; i++) for (let j = i + 1; j < values.length; j++) if (values[i]! > values[j]!) n++;
  return n;
}

export function describeArrayStep(step: ArrayStep, arr: readonly number[]): string {
  switch (step.type) {
    case 'compare':
      return step.values ? `Compare ${step.values[0]} and ${step.values[1]}` : `Compare ${arr[step.i]} and ${arr[step.j]}`;
    case 'swap':
      return `Swap positions ${step.i} and ${step.j}`;
    case 'write':
      return `Write ${step.value} to position ${step.i}`;
    case 'settle':
      return `Position ${step.i} is final`;
    case 'pivot':
      return `Pivot ${arr[step.i]}`;
    case 'probe':
      return `Check position ${step.mid} (${arr[step.mid]}) in [${step.lo}, ${step.hi}]`;
    case 'found':
      return `Found at position ${step.i}`;
    case 'missing':
      return 'Not in the array';
  }
}
