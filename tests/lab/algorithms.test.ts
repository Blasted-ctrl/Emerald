import { LruCache, simulateLru } from '@/features/lab/engines/lru';
import { seededInts } from '@/features/lab/engines/random';
import {
  applyStep,
  arrayAt,
  countInversions,
  describeArrayStep,
  searchTrace,
  settledAt,
  sortTrace,
  undoStep,
  type SortAlgorithm,
} from '@/features/lab/engines/sorting';
import { layoutTree, runStructure, snapshotValues, treeHeight, type Operation } from '@/features/lab/engines/structures';

const ALGORITHMS: SortAlgorithm[] = ['bubble', 'insertion', 'merge', 'quick'];

describe('sorting traces', () => {
  const inputs = [
    [5, 1, 4, 2, 8],
    [1, 2, 3, 4, 5],
    [5, 4, 3, 2, 1],
    [3, 3, 1, 3, 2],
    [],
    [7],
    seededInts(32, -50, 50, 42),
  ];

  it.each(ALGORITHMS)('%s sorts and its trace replays forwards and backwards', (alg) => {
    for (const input of inputs) {
      const tr = sortTrace(alg, input);
      const expected = input.slice().sort((a, b) => a - b);
      expect(tr.final).toEqual(expected);
      expect(arrayAt(tr, tr.steps.length)).toEqual(expected);
      expect(tr.initial).toEqual(input);
      // Undo every step from the end: back to the input.
      const arr = tr.final.slice();
      for (let s = tr.steps.length - 1; s >= 0; s--) undoStep(arr, tr.steps[s]!);
      expect(arr).toEqual(input);
      // Every index is settled by the end.
      expect(settledAt(tr, tr.steps.length).size).toBe(input.length);
    }
  });

  it('bubble and insertion sort swap exactly once per inversion', () => {
    const input = [5, 1, 4, 2, 8];
    expect(countInversions(input)).toBe(4);
    expect(sortTrace('bubble', input).stats.swaps).toBe(4);
    expect(sortTrace('insertion', input).stats.swaps).toBe(4);
    const big = seededInts(20, 0, 99, 9);
    expect(sortTrace('bubble', big).stats.swaps).toBe(countInversions(big));
  });

  it('has the textbook comparison counts', () => {
    // Bubble sort with the early exit makes one pass over sorted input.
    expect(sortTrace('bubble', [1, 2, 3, 4, 5]).stats.comparisons).toBe(4);
    expect(sortTrace('bubble', [5, 4, 3, 2, 1]).stats.comparisons).toBe(10);
    expect(sortTrace('insertion', [1, 2, 3, 4, 5]).stats.comparisons).toBe(4);
    // Lomuto quicksort is quadratic on sorted input: n(n-1)/2 comparisons.
    expect(sortTrace('quick', [1, 2, 3, 4, 5, 6]).stats.comparisons).toBe(15);
    // Merge sort writes n log2 n values for n a power of two.
    expect(sortTrace('merge', [8, 7, 6, 5, 4, 3, 2, 1]).stats.writes).toBe(24);
    expect(sortTrace('merge', [8, 7, 6, 5, 4, 3, 2, 1]).stats.comparisons).toBe(12);
  });

  it('applyStep and undoStep are inverses', () => {
    const arr = [1, 2, 3];
    const steps = [
      { type: 'swap', i: 0, j: 2 },
      { type: 'write', i: 1, value: 9, prev: 2 },
    ] as const;
    for (const s of steps) applyStep(arr, s);
    expect(arr).toEqual([3, 9, 1]);
    for (const s of [...steps].reverse()) undoStep(arr, s);
    expect(arr).toEqual([1, 2, 3]);
  });

  it('describes steps', () => {
    expect(describeArrayStep({ type: 'compare', i: 0, j: 1 }, [4, 2])).toBe('Compare 4 and 2');
    expect(describeArrayStep({ type: 'swap', i: 0, j: 1 }, [4, 2])).toBe('Swap positions 0 and 1');
  });

  it('rejects oversized input', () => {
    expect(() => sortTrace('bubble', new Array(33).fill(1))).toThrow(/At most/);
  });
});

describe('search traces', () => {
  const values = [3, 9, 1, 7, 5, 11, 13, 15];

  it('binary search halves the window on the sorted copy', () => {
    const tr = searchTrace('binary-search', values, 13);
    expect(tr.initial).toEqual([1, 3, 5, 7, 9, 11, 13, 15]);
    expect(tr.foundAt).toBe(6);
    expect(tr.stats.comparisons).toBeLessThanOrEqual(Math.floor(Math.log2(values.length)) + 1);
    expect(tr.steps.at(-1)).toEqual({ type: 'found', i: 6 });
    const miss = searchTrace('binary-search', values, 4);
    expect(miss.foundAt).toBe(-1);
    expect(miss.steps.at(-1)).toEqual({ type: 'missing' });
  });

  it('linear search scans in order', () => {
    const tr = searchTrace('linear-search', values, 7);
    expect(tr.foundAt).toBe(3);
    expect(tr.stats.comparisons).toBe(4);
    expect(searchTrace('linear-search', values, 100).stats.comparisons).toBe(values.length);
  });
});

describe('data structures', () => {
  const lastValues = (frames: ReturnType<typeof runStructure>) => snapshotValues(frames.at(-1)!.snapshot);

  it('stack is last in, first out and reports underflow', () => {
    const ops: Operation[] = [{ op: 'push', value: 1 }, { op: 'push', value: 2 }, { op: 'push', value: 3 }, { op: 'pop' }];
    expect(lastValues(runStructure('stack', ops))).toEqual([1, 2]);
    const under = runStructure('stack', [{ op: 'pop' }]);
    expect(under.at(-1)!.note).toMatch(/underflow/);
  });

  it('queue is first in, first out', () => {
    const ops: Operation[] = [{ op: 'enqueue', value: 1 }, { op: 'enqueue', value: 2 }, { op: 'dequeue' }, { op: 'enqueue', value: 3 }];
    expect(lastValues(runStructure('queue', ops))).toEqual([2, 3]);
    expect(runStructure('queue', [{ op: 'dequeue' }]).at(-1)!.note).toMatch(/underflow/);
  });

  it('linked list walks to find, insert and delete', () => {
    const frames = runStructure('linked-list', [
      { op: 'insert', value: 3 },
      { op: 'insert', value: 8 },
      { op: 'insert', value: 5 },
      { op: 'search', value: 5 },
      { op: 'delete', value: 8 },
      { op: 'delete', value: 42 },
    ]);
    expect(lastValues(frames)).toEqual([3, 5]);
    const searchFrames = frames.filter((f) => f.opIndex === 3);
    // Visits 3, 8, 5 then reports the hit.
    expect(searchFrames.map((f) => f.highlight.length)).toEqual([1, 1, 1, 0]);
    expect(searchFrames.at(-1)!.result).toHaveLength(1);
    expect(frames.at(-1)!.note).toMatch(/not in the list/);
  });

  it('BST keeps order through inserts and all three delete cases', () => {
    const inserts: Operation[] = [50, 30, 70, 20, 40, 60, 80, 35].map((value) => ({ op: 'insert', value }));
    let frames = runStructure('bst', inserts);
    expect(lastValues(frames)).toEqual([20, 30, 35, 40, 50, 60, 70, 80]);
    // Leaf, one child (40 has 35), two children (30), root with two children (50).
    for (const [v, expected] of [
      [20, [30, 35, 40, 50, 60, 70, 80]],
      [40, [30, 35, 50, 60, 70, 80]],
      [70, [30, 35, 50, 60, 80]],
      [50, [30, 35, 60, 80]],
    ] as [number, number[]][]) {
      inserts.push({ op: 'delete', value: v });
      frames = runStructure('bst', inserts);
      expect(lastValues(frames)).toEqual(expected);
    }
    const tree = frames.at(-1)!.snapshot;
    if (tree.kind !== 'tree') throw new Error('expected a tree');
    expect(tree.tree.nodes[tree.tree.root!]!.value).toBe(60);
  });

  it('BST search visits the root-to-node path; duplicates are ignored', () => {
    const ops: Operation[] = [50, 30, 70, 60].map((value) => ({ op: 'insert', value }));
    const frames = runStructure('bst', [...ops, { op: 'search', value: 60 }, { op: 'insert', value: 30 }, { op: 'search', value: 65 }]);
    const found = frames.filter((f) => f.opIndex === 4).at(-1)!;
    expect(found.note).toBe('Found 60 at depth 2');
    expect(frames.filter((f) => f.opIndex === 5).at(-1)!.note).toMatch(/already in the tree/);
    expect(frames.at(-1)!.note).toMatch(/not in the tree/);
    const snap = frames.at(-1)!.snapshot;
    if (snap.kind !== 'tree') throw new Error('expected a tree');
    expect(treeHeight(snap.tree)).toBe(3);
    const layout = layoutTree(snap.tree);
    expect(layout.nodes.map((n) => n.value)).toEqual([30, 50, 60, 70]);
    expect(layout.nodes.map((n) => n.x)).toEqual([0, 1, 2, 3]);
    expect(layout.edges).toHaveLength(3);
  });
});

describe('LRU cache', () => {
  it('evicts the least recently used key', () => {
    const c = new LruCache<string, number>(2);
    c.put('a', 1);
    c.put('b', 2);
    expect(c.get('a')).toBe(1);
    expect(c.put('c', 3).evicted).toBe('b');
    expect(c.keys()).toEqual(['c', 'a']);
    expect(c.get('b')).toBeUndefined();
    expect(() => new LruCache(0)).toThrow();
  });

  it('traces hits, misses and evictions', () => {
    const tr = simulateLru(3, ['A', 'B', 'C', 'A', 'D', 'B', 'E', 'A', 'B', 'C', 'D', 'E']);
    expect(tr.events.map((e) => (e.hit ? 'H' : 'M')).join('')).toBe('MMMHMMMMHMMM');
    expect(tr.hits).toBe(2);
    expect(tr.misses).toBe(10);
    expect(tr.evictions).toBe(7);
    expect(tr.events[4]).toEqual({ key: 'D', hit: false, evicted: 'B', cache: ['D', 'A', 'C'] });
    expect(tr.events.every((e) => e.cache.length <= 3)).toBe(true);
  });
});
