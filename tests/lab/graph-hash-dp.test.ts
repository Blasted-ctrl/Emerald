import { CATALOGUE } from '@/features/lab/catalogue';
import { knapsackTable, lcsTable, parseItems } from '@/features/lab/engines/dp';
import { adjacency, circleLayout, formatEdges, parseEdges, runGraph, type Edge, type Graph } from '@/features/lab/engines/graph';
import { hashOf, runHash, type HashOp } from '@/features/lab/engines/hashing';
import { seededInts, seededRandom } from '@/features/lab/engines/random';
import { layoutCallTree, runRecursion } from '@/features/lab/engines/recursion';
import { validateVisualization } from '@/features/lab/schema';

const defaultGraph = (): Graph & { start: string; target: string } => {
  const viz = CATALOGUE.find((e) => e.id === 'graph')!.create();
  if (viz.type !== 'graph') throw new Error('expected graph');
  return { directed: viz.params.directed, nodes: viz.params.nodes, edges: viz.params.edges, start: viz.params.start, target: viz.params.target };
};

describe('graph search', () => {
  it('BFS on the default graph: order and fewest edges', () => {
    const g = defaultGraph();
    const t = runGraph('bfs', g, 'A', 'F');
    expect(t.order).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(t.hops).toBe(3);
    expect(t.path).toEqual(['A', 'B', 'D', 'F']);
    expect(t.dist).toEqual({ A: 0, B: 1, C: 1, D: 2, E: 2, F: 3 });
  });

  it('DFS goes deep first, neighbours alphabetical', () => {
    const t = runGraph('dfs', defaultGraph(), 'A', 'F');
    // A -> B -> C -> D -> E -> F (each first unvisited neighbour in order).
    expect(t.order).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(t.path).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    const star: Graph = { directed: false, nodes: ['A', 'B', 'C', 'D'], edges: [{ from: 'A', to: 'C', weight: 1 }, { from: 'A', to: 'B', weight: 1 }, { from: 'B', to: 'D', weight: 1 }] };
    expect(runGraph('dfs', star, 'A', 'C').order).toEqual(['A', 'B', 'D', 'C']);
    expect(runGraph('bfs', star, 'A', 'D').order).toEqual(['A', 'B', 'C', 'D']);
  });

  it('Dijkstra on the default graph', () => {
    const t = runGraph('dijkstra', defaultGraph(), 'A', 'F');
    expect(t.dist).toEqual({ A: 0, B: 3, C: 2, D: 8, E: 10, F: 13 });
    expect(t.distance).toBe(13);
    expect(t.path).toEqual(['A', 'C', 'B', 'D', 'E', 'F']);
    expect(t.order).toEqual(['A', 'C', 'B', 'D', 'E', 'F']);
  });

  it('Dijkstra matches Bellman-Ford on seeded random graphs', () => {
    const rnd = seededRandom(7);
    for (let trial = 0; trial < 40; trial++) {
      const nodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
      const edges: Edge[] = [];
      const seen = new Set<string>();
      const directed = trial % 2 === 0;
      for (let k = 0; k < 12; k++) {
        const a = nodes[Math.floor(rnd() * 7)]!;
        const b = nodes[Math.floor(rnd() * 7)]!;
        const key = directed || a < b ? `${a}${b}` : `${b}${a}`;
        if (a === b || seen.has(key)) continue;
        seen.add(key);
        edges.push({ from: a, to: b, weight: Math.floor(rnd() * 10) });
      }
      const g: Graph = { directed, nodes, edges };
      const bf: Record<string, number> = Object.fromEntries(nodes.map((n) => [n, Infinity]));
      bf.A = 0;
      const adj = adjacency(g);
      for (let r = 0; r < nodes.length; r++) {
        for (const [u, list] of adj) for (const { to, weight } of list) if (bf[u]! + weight < bf[to]!) bf[to] = bf[u]! + weight;
      }
      const t = runGraph('dijkstra', g, 'A', 'G');
      expect(t.dist).toEqual(bf);
      expect(t.distance).toBe(Number.isFinite(bf.G!) ? bf.G : -1);
    }
  });

  it('respects edge direction and reports unreachable targets', () => {
    const g: Graph = { directed: true, nodes: ['A', 'B', 'C'], edges: [{ from: 'B', to: 'A', weight: 1 }, { from: 'A', to: 'C', weight: 2 }] };
    const t = runGraph('bfs', g, 'A', 'B');
    expect(t.order).toEqual(['A', 'C']);
    expect(t.path).toBeNull();
    expect(t.hops).toBe(-1);
    expect(runGraph('dijkstra', g, 'A', 'B').distance).toBe(-1);
    expect(runGraph('bfs', { ...g, directed: false }, 'A', 'B').hops).toBe(1);
    expect(runGraph('dfs', g, 'A', 'B').steps.at(-1)!.note).toMatch(/cannot be reached/);
  });

  it('first step is untouched, so a hidden result reveals nothing', () => {
    const t = runGraph('bfs', defaultGraph(), 'A', 'F');
    expect(t.steps[0]!.discovered).toEqual([]);
    expect(t.steps[0]!.current).toBeNull();
  });

  it('parses and formats edge text', () => {
    const p = parseEdges('A-B 4, A-C, D', false);
    expect(p).toEqual({ ok: true, nodes: ['A', 'B', 'C', 'D'], edges: [{ from: 'A', to: 'B', weight: 4 }, { from: 'A', to: 'C', weight: 1 }] });
    if (p.ok) expect(formatEdges(p.nodes, p.edges)).toBe('A-B 4, A-C 1, D');
    expect(parseEdges('A-A 1', false).ok).toBe(false);
    expect(parseEdges('A-B, B-A', false).ok).toBe(false);
    expect(parseEdges('A-B, B-A', true).ok).toBe(true);
    expect(parseEdges('A-B 100', false).ok).toBe(false);
    expect(parseEdges('A', false).ok).toBe(false);
    expect(parseEdges('A-B, C-D, E-F, G-H, I-J', false).ok).toBe(false);
  });

  it('lays nodes out on a circle', () => {
    const pts = circleLayout(4);
    expect(pts[0]!.x).toBeCloseTo(0);
    expect(pts[0]!.y).toBeCloseTo(-1);
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeCloseTo(1);
  });
});

describe('hash tables', () => {
  const defaults = (): HashOp[] => {
    const viz = CATALOGUE.find((e) => e.id === 'hash-table')!.create();
    if (viz.type !== 'hash-table') throw new Error('expected hash table');
    return viz.params.operations;
  };
  const keys = (t: ReturnType<typeof runHash>) => t.final.slots.map((s) => (s.state === 'key' ? s.key : s.state === 'tombstone' ? 'T' : null));

  it('linear probing on the default operations, worked by hand', () => {
    const t = runHash(7, 'linear', defaults());
    // 10->3, 22->1, 31->3 taken ->4, 4->4 taken ->5, 15->1 taken ->2, 28->0.
    expect(t.results.slice(0, 6).map((r) => r.slot)).toEqual([3, 1, 4, 5, 2, 0]);
    expect(t.results.slice(0, 6).map((r) => r.probes.length)).toEqual([1, 1, 2, 2, 2, 1]);
    expect(t.collisions).toBe(3);
    // search 31: 3, 4. delete 22 at 1. search 15: 1 (tombstone), 2.
    expect(t.results[6]).toMatchObject({ outcome: 'found', slot: 4, probes: [3, 4] });
    expect(t.results[7]).toMatchObject({ outcome: 'deleted', slot: 1 });
    expect(t.results[8]).toMatchObject({ outcome: 'found', slot: 2, probes: [1, 2] });
    expect(keys(t)).toEqual([28, 'T', 15, 10, 31, 4, null]);
    expect(t.loadFactor).toBeCloseTo(5 / 7);
  });

  it('quadratic probing jumps by squares', () => {
    const t = runHash(7, 'quadratic', [10, 3, 17, 24].map((key) => ({ op: 'insert' as const, key })));
    // All hash to 3: 3; 3+1=4; 3+1,3+4=0; 3,4,0,3+9=12%7=5.
    expect(t.results.map((r) => r.slot)).toEqual([3, 4, 0, 5]);
    expect(t.results[3]!.probes).toEqual([3, 4, 0, 5]);
  });

  it('quadratic probing can miss free slots', () => {
    // m = 4: squares mod 4 are 0 and 1, so from home 0 only slots 0 and 1 are ever tried.
    const t = runHash(4, 'quadratic', [0, 4, 8].map((key) => ({ op: 'insert' as const, key })));
    expect(t.results[2]!.outcome).toBe('full');
    expect(t.final.slots.filter((s) => s.state === 'empty').length).toBe(2);
  });

  it('chaining appends to lists and counts entries compared', () => {
    const t = runHash(5, 'chaining', [
      { op: 'insert', key: 3 },
      { op: 'insert', key: 8 },
      { op: 'insert', key: 13 },
      { op: 'insert', key: 8 },
      { op: 'search', key: 13 },
      { op: 'delete', key: 8 },
      { op: 'search', key: 18 },
    ]);
    expect(t.results.map((r) => r.probes.length)).toEqual([0, 1, 2, 2, 3, 2, 2]);
    expect(t.results[3]!.outcome).toBe('duplicate');
    expect(t.results[3]!.collision).toBe(false);
    expect(t.collisions).toBe(2);
    expect(t.final.chains[3]).toEqual([3, 13]);
    expect(t.results[6]!.outcome).toBe('not-found');
  });

  it('tombstones keep searches going and are reused by inserts', () => {
    const t = runHash(5, 'linear', [
      { op: 'insert', key: 1 },
      { op: 'insert', key: 6 },
      { op: 'delete', key: 1 },
      { op: 'search', key: 6 },
      { op: 'insert', key: 6 },
      { op: 'insert', key: 11 },
    ]);
    expect(t.results[3]).toMatchObject({ outcome: 'found', slot: 2, probes: [1, 2] });
    // Inserting 6 again finds it past the tombstone: a duplicate, not a second copy.
    expect(t.results[4]!.outcome).toBe('duplicate');
    // 11 reuses the tombstone in slot 1.
    expect(t.results[5]).toMatchObject({ outcome: 'inserted', slot: 1 });
    expect(t.final.slots.filter((s) => s.state === 'key').length).toBe(2);
  });

  it('reports a full table', () => {
    const t = runHash(3, 'linear', [0, 1, 2, 3].map((key) => ({ op: 'insert' as const, key })));
    expect(t.results[3]).toMatchObject({ outcome: 'full', slot: null, probes: [0, 1, 2] });
    expect(t.results[3]!.collision).toBe(true);
  });

  it('frames record each probe', () => {
    const t = runHash(7, 'linear', [{ op: 'insert', key: 10 }, { op: 'insert', key: 17 }]);
    const second = t.frames.filter((f) => f.opIndex === 1);
    expect(second.map((f) => f.probes)).toEqual([[3], [3, 4], [3, 4]]);
    expect(second.at(-1)!.result).toBe(4);
    expect(hashOf(17, 7)).toBe(3);
  });
});

describe('recursion', () => {
  const F = (n: number): number => (n < 2 ? n : F(n - 1) + F(n - 2));

  it('naive Fibonacci makes 2F(n+1) - 1 calls', () => {
    for (let n = 0; n <= 9; n++) {
      const t = runRecursion('fibonacci', n);
      expect(t.calls).toBe(2 * F(n + 1) - 1);
      expect(t.value).toBe(String(F(n)));
      expect(t.maxDepth).toBe(Math.max(1, n));
    }
  });

  it('memoised Fibonacci makes 2n - 1 calls', () => {
    for (let n = 1; n <= 9; n++) {
      const t = runRecursion('fibonacci', n, true);
      expect(t.calls).toBe(2 * n - 1);
      expect(t.value).toBe(String(F(n)));
      expect(t.memoHits).toBe(Math.max(0, n - 2));
    }
    expect(runRecursion('fibonacci', 0, true).calls).toBe(1);
  });

  it('factorial makes n + 1 calls', () => {
    const t = runRecursion('factorial', 5);
    expect(t.value).toBe('120');
    expect(t.calls).toBe(6);
    expect(t.maxDepth).toBe(6);
    expect(runRecursion('factorial', 12).value).toBe('479001600');
    expect(runRecursion('factorial', 0).calls).toBe(1);
  });

  it('fast powers of two', () => {
    const calls = (n: number): number => (n === 0 ? 1 : 1 + calls(n % 2 === 0 ? n / 2 : n - 1));
    for (const n of [0, 1, 2, 7, 10, 31, 64]) {
      const t = runRecursion('power', n);
      expect(t.value).toBe((2n ** BigInt(n)).toString());
      expect(t.calls).toBe(calls(n));
    }
    expect(runRecursion('power', 64).value).toBe('18446744073709551616');
  });

  it('Towers of Hanoi: 2^n - 1 legal moves ending on peg C', () => {
    for (let n = 1; n <= 6; n++) {
      const t = runRecursion('hanoi', n);
      expect(t.moves.length).toBe(2 ** n - 1);
      expect(t.calls).toBe(2 ** n - 1);
      expect(t.value).toBe(String(2 ** n - 1));
      const pegs: Record<string, number[]> = { A: Array.from({ length: n }, (_, i) => n - i), B: [], C: [] };
      for (const m of t.moves) {
        const disk = pegs[m.from]!.pop();
        expect(disk).toBe(m.disk);
        const top = pegs[m.to]!.at(-1);
        if (top !== undefined) expect(top).toBeGreaterThan(m.disk);
        pegs[m.to]!.push(m.disk);
      }
      expect(pegs.C).toEqual(Array.from({ length: n }, (_, i) => n - i));
      expect(t.events.at(-1)!.pegs![2]).toEqual(pegs.C);
    }
  });

  it('events keep the stack and the tree consistent', () => {
    const t = runRecursion('fibonacci', 4);
    expect(t.events.length).toBe(2 * t.calls);
    expect(t.events.at(-1)!.stack).toEqual([]);
    for (const nd of t.nodes) {
      expect(nd.returnAt).toBeGreaterThan(nd.callAt);
      if (nd.parent != null) expect(t.nodes[nd.parent]!.depth).toBe(nd.depth - 1);
    }
    expect(Math.max(...t.events.map((e) => e.stack.length))).toBe(t.maxDepth);
    const layout = layoutCallTree(t.nodes);
    expect(layout.columns).toBe(F(5)); // leaves of the fib(4) tree
    expect(layout.levels).toBe(4);
    const root = t.nodes.find((nd) => nd.parent == null)!;
    const kids = t.nodes.filter((nd) => nd.parent === root.id);
    expect(layout.x[root.id]).toBe((layout.x[kids[0]!.id]! + layout.x[kids[1]!.id]!) / 2);
  });
});

describe('dynamic programming', () => {
  const isSubsequence = (s: string, of: string) => {
    let i = 0;
    for (const ch of of) if (ch === s[i]) i++;
    return i === s.length;
  };
  const bruteLcs = (a: string, b: string): number => {
    let best = 0;
    for (let mask = 0; mask < 1 << a.length; mask++) {
      let s = '';
      for (let i = 0; i < a.length; i++) if (mask & (1 << i)) s += a[i];
      if (s.length > best && isSubsequence(s, b)) best = s.length;
    }
    return best;
  };

  it('LCS of ABCBDAB and BDCABA is 4', () => {
    const r = lcsTable('ABCBDAB', 'BDCABA');
    expect(r.answer).toBe(4);
    expect(r.lcs).toHaveLength(4);
    expect(isSubsequence(r.lcs, 'ABCBDAB')).toBe(true);
    expect(isSubsequence(r.lcs, 'BDCABA')).toBe(true);
    expect(r.steps.length).toBe(7 * 6);
    expect(r.path[0]).toEqual([7, 6]);
  });

  it('LCS matches brute force on seeded random strings', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const a = seededInts(1 + (seed % 8), 0, 2, seed).map((k) => 'ABC'[k]).join('');
      const b = seededInts(1 + ((seed * 3) % 9), 0, 2, seed + 100).map((k) => 'ABC'[k]).join('');
      const r = lcsTable(a, b);
      expect(r.answer).toBe(bruteLcs(a, b));
      expect(r.lcs.length).toBe(r.answer);
      expect(isSubsequence(r.lcs, a) && isSubsequence(r.lcs, b)).toBe(true);
    }
  });

  it('knapsack classic instance: 9 with weights 3 and 4', () => {
    const r = knapsackTable([1, 3, 4, 5], [1, 4, 5, 7], 7);
    expect(r.answer).toBe(9);
    expect(r.items).toEqual([1, 2]);
    expect(r.steps.length).toBe(4 * 8);
  });

  it('knapsack matches brute force on seeded random instances', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const n = 1 + (seed % 6);
      const w = seededInts(n, 1, 10, seed);
      const v = seededInts(n, 1, 30, seed + 50);
      const cap = 1 + (seed % 20);
      let best = 0;
      for (let mask = 0; mask < 1 << n; mask++) {
        let tw = 0;
        let tv = 0;
        for (let i = 0; i < n; i++) {
          if (!(mask & (1 << i))) continue;
          tw += w[i]!;
          tv += v[i]!;
        }
        if (tw <= cap) best = Math.max(best, tv);
      }
      const r = knapsackTable(w, v, cap);
      expect(r.answer).toBe(best);
      expect(r.items.reduce((s, i) => s + w[i]!, 0)).toBeLessThanOrEqual(cap);
      expect(r.items.reduce((s, i) => s + v[i]!, 0)).toBe(best);
    }
  });

  it('handles empty inputs', () => {
    expect(lcsTable('', 'ABC')).toMatchObject({ answer: 0, lcs: '', steps: [] });
    expect(lcsTable('AB', '')).toMatchObject({ answer: 0, lcs: '' });
    expect(knapsackTable([], [], 5)).toMatchObject({ answer: 0, items: [], steps: [] });
  });

  it('parses knapsack items', () => {
    expect(parseItems('1:1, 3:4', 6, 20, 99)).toEqual({ ok: true, weights: [1, 3], values: [1, 4] });
    expect(parseItems('', 6, 20, 99)).toEqual({ ok: true, weights: [], values: [] });
    expect(parseItems('0:4', 6, 20, 99).ok).toBe(false);
    expect(parseItems('3', 6, 20, 99).ok).toBe(false);
  });
});

describe('algorithm catalogue defaults', () => {
  it('validate', () => {
    for (const id of ['graph', 'hash-table', 'recursion', 'dp']) {
      const r = validateVisualization(CATALOGUE.find((e) => e.id === id)!.create());
      if (!r.ok) throw new Error(`${id}: ${r.errors.join('; ')}`);
    }
  });
});
