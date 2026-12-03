/**
 * Breadth-first search, recursive depth-first search and Dijkstra's shortest
 * paths on a small labelled graph, each recorded as a list of steps. Every
 * step is a full snapshot (sets, frontier, distances), so a player can jump
 * to any step. Neighbours are always explored in alphabetical order and
 * Dijkstra breaks distance ties alphabetically, so traces are deterministic.
 */

export type GraphAlgorithmKind = 'bfs' | 'dfs' | 'dijkstra';
export type Edge = { from: string; to: string; weight: number };
export type Graph = { directed: boolean; nodes: readonly string[]; edges: readonly Edge[] };
export type Neighbour = { to: string; weight: number };

export type GraphStep = {
  /** Node being expanded (dequeued, entered or taken from the queue). */
  current: string | null;
  /** Edge being examined. */
  edge: { from: string; to: string } | null;
  /** BFS: the queue, front first. DFS: the recursion stack, bottom first. Dijkstra: unfinished nodes with a finite distance, closest first. */
  frontier: string[];
  /** Discovered (BFS: enqueued; DFS: entered; Dijkstra: given a finite distance). */
  discovered: string[];
  /** Fully processed (BFS: dequeued; DFS: returned from; Dijkstra: distance final). */
  finished: string[];
  /** BFS: hops; DFS: depth in the DFS tree; Dijkstra: tentative distance. Infinity when unknown. */
  dist: Record<string, number>;
  prev: Record<string, string | null>;
  /** Nodes expanded so far, in order. */
  order: string[];
  note: string;
};

export type GraphTrace = {
  algorithm: GraphAlgorithmKind;
  /** Step 0 is the untouched graph. */
  steps: GraphStep[];
  /** Nodes in the order they were expanded. */
  order: string[];
  dist: Record<string, number>;
  prev: Record<string, string | null>;
  /** Path from start to target through `prev`, or null when unreachable. */
  path: string[] | null;
  /** Edges on that path (BFS: fewest; DFS: the DFS-tree path); -1 when unreachable. */
  hops: number;
  /** Sum of weights along the path; -1 when unreachable. */
  distance: number;
};

export const ALGORITHM_NAMES: Record<GraphAlgorithmKind, string> = {
  bfs: 'Breadth-first search',
  dfs: 'Depth-first search',
  dijkstra: 'Dijkstra',
};

const byLabel = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Neighbour lists in alphabetical order; undirected edges are added both ways. */
export function adjacency(g: Graph): Map<string, Neighbour[]> {
  const adj = new Map<string, Neighbour[]>();
  for (const n of g.nodes) adj.set(n, []);
  for (const e of g.edges) {
    adj.get(e.from)?.push({ to: e.to, weight: e.weight });
    if (!g.directed) adj.get(e.to)?.push({ to: e.from, weight: e.weight });
  }
  for (const list of adj.values()) list.sort((a, b) => byLabel(a.to, b.to));
  return adj;
}

function pathTo(prev: Record<string, string | null>, start: string, target: string, reached: boolean): string[] | null {
  if (!reached) return null;
  const path = [target];
  let cur = target;
  while (cur !== start) {
    const p = prev[cur];
    if (p == null) return null;
    path.push(p);
    cur = p;
  }
  return path.reverse();
}

function edgeWeight(adj: Map<string, Neighbour[]>, from: string, to: string): number {
  return adj.get(from)?.find((n) => n.to === to)?.weight ?? 0;
}

export function runGraph(algorithm: GraphAlgorithmKind, g: Graph, start: string, target: string): GraphTrace {
  const adj = adjacency(g);
  const dist: Record<string, number> = {};
  const prev: Record<string, string | null> = {};
  for (const n of g.nodes) {
    dist[n] = Infinity;
    prev[n] = null;
  }
  const discovered = new Set<string>();
  const finished = new Set<string>();
  const order: string[] = [];
  const steps: GraphStep[] = [];
  let frontier: string[] = [];
  const snap = (current: string | null, edge: GraphStep['edge'], note: string) =>
    steps.push({
      current,
      edge,
      frontier: frontier.slice(),
      discovered: [...discovered],
      finished: [...finished],
      dist: { ...dist },
      prev: { ...prev },
      order: order.slice(),
      note,
    });
  const has = g.nodes.includes(start);

  snap(null, null, `Ready to search from ${start}`);
  if (has) {
    if (algorithm === 'bfs') {
      dist[start] = 0;
      discovered.add(start);
      frontier = [start];
      snap(null, null, `Enqueue ${start}`);
      while (frontier.length) {
        const u = frontier.shift()!;
        order.push(u);
        snap(u, null, `Dequeue ${u} (${dist[u]} edge${dist[u] === 1 ? '' : 's'} from ${start})`);
        for (const { to } of adj.get(u)!) {
          if (!discovered.has(to)) {
            discovered.add(to);
            dist[to] = dist[u]! + 1;
            prev[to] = u;
            frontier.push(to);
            snap(u, { from: u, to }, `${to} is new: enqueue it at distance ${dist[to]}`);
          } else snap(u, { from: u, to }, `${to} was already seen`);
        }
        finished.add(u);
      }
    } else if (algorithm === 'dfs') {
      const visit = (u: string, depth: number) => {
        discovered.add(u);
        dist[u] = depth;
        order.push(u);
        frontier.push(u);
        snap(u, null, `Visit ${u}`);
        for (const { to } of adj.get(u)!) {
          if (!discovered.has(to)) {
            prev[to] = u;
            snap(u, { from: u, to }, `${to} is unvisited: go deeper`);
            visit(to, depth + 1);
            snap(u, null, `Back at ${u}`);
          } else snap(u, { from: u, to }, `${to} was already visited`);
        }
        frontier.pop();
        finished.add(u);
        snap(u, null, `${u} is finished: return`);
      };
      visit(start, 0);
    } else {
      dist[start] = 0;
      discovered.add(start);
      const open = () => g.nodes.filter((n) => !finished.has(n) && Number.isFinite(dist[n])).sort((a, b) => dist[a]! - dist[b]! || byLabel(a, b));
      frontier = open();
      snap(null, null, `${start} starts at distance 0`);
      for (;;) {
        const queue = open();
        if (!queue.length) break;
        const u = queue[0]!;
        finished.add(u);
        order.push(u);
        frontier = open();
        snap(u, null, `Take ${u}, the closest unfinished node: its distance ${dist[u]} is final`);
        for (const { to, weight } of adj.get(u)!) {
          if (finished.has(to)) {
            snap(u, { from: u, to }, `${to} is already final`);
            continue;
          }
          const alt = dist[u]! + weight;
          if (alt < dist[to]!) {
            const old = dist[to]!;
            dist[to] = alt;
            prev[to] = u;
            discovered.add(to);
            frontier = open();
            snap(u, { from: u, to }, `${dist[u]} + ${weight} = ${alt} beats ${Number.isFinite(old) ? old : '∞'}: ${to} now ${alt} via ${u}`);
          } else snap(u, { from: u, to }, `${dist[u]} + ${weight} = ${alt} does not beat ${dist[to]}`);
        }
      }
    }
  }
  frontier = [];
  const reached = has && order.includes(target);
  const path = pathTo(prev, start, target, reached);
  let distance = -1;
  if (path) {
    distance = 0;
    for (let i = 1; i < path.length; i++) distance += edgeWeight(adj, path[i - 1]!, path[i]!);
  }
  const hops = path ? path.length - 1 : -1;
  snap(
    null,
    null,
    !has
      ? `${start} is not in the graph`
      : path
        ? `Done. Path to ${target}: ${path.join(' → ')}${algorithm === 'dijkstra' ? `, length ${distance}` : `, ${hops} edge${hops === 1 ? '' : 's'}`}`
        : `Done. ${target} cannot be reached from ${start}`,
  );
  return { algorithm, steps, order, dist: { ...dist }, prev: { ...prev }, path, hops, distance };
}

/** Points on a unit circle, first at the top, going clockwise; x and y in [-1, 1] with y downwards. */
export function circleLayout(count: number): { x: number; y: number }[] {
  if (count === 1) return [{ x: 0, y: 0 }];
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / count;
    return { x: Math.cos(a), y: Math.sin(a) };
  });
}

export const MAX_NODES = 8;
export const MAX_EDGES = 20;
export const MAX_WEIGHT = 99;

export type ParsedGraph = { ok: true; nodes: string[]; edges: Edge[] } | { ok: false; error: string };

/**
 * Reads "A-B 4, A-C 2, D" (an edge with an optional weight, default 1, or a
 * lone node). With `directed`, A-B means from A to B. Nodes come out sorted.
 */
export function parseEdges(text: string, directed: boolean): ParsedGraph {
  const nodes = new Set<string>();
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const tokens = text
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const tok of tokens) {
    const m = /^([A-Za-z0-9]{1,3})\s*(?:-+>?\s*([A-Za-z0-9]{1,3})(?:\s+(\d{1,2}))?)?$/.exec(tok);
    if (!m) return { ok: false, error: `Could not read "${tok}". Write edges as A-B 4` };
    const from = m[1]!;
    nodes.add(from);
    if (m[2] === undefined) continue;
    const to = m[2];
    if (from === to) return { ok: false, error: `${from}-${to} joins a node to itself` };
    const key = !directed && to < from ? `${to}>${from}` : `${from}>${to}`;
    if (seen.has(key)) return { ok: false, error: `${from}-${to} is listed twice` };
    seen.add(key);
    nodes.add(to);
    edges.push({ from, to, weight: m[3] === undefined ? 1 : Number(m[3]) });
  }
  if (nodes.size < 2) return { ok: false, error: 'Use at least two nodes' };
  if (nodes.size > MAX_NODES) return { ok: false, error: `At most ${MAX_NODES} nodes` };
  if (edges.length > MAX_EDGES) return { ok: false, error: `At most ${MAX_EDGES} edges` };
  return { ok: true, nodes: [...nodes].sort(byLabel), edges };
}

/** Text for the edge editor; nodes without edges are listed on their own. */
export function formatEdges(nodes: readonly string[], edges: readonly Edge[]): string {
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  return [...edges.map((e) => `${e.from}-${e.to} ${e.weight}`), ...nodes.filter((n) => !used.has(n))].join(', ');
}
