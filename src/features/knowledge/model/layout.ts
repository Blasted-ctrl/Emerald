/**
 * Deterministic force-directed layout (Fruchterman–Reingold) for the
 * knowledge graph. Same nodes and edges in, same positions out: the random
 * start comes from a seeded generator, and nodes are processed in id order.
 *
 * Nodes of one group (course) start near a shared anchor on a circle and are
 * pulled gently towards it, so courses form loose clusters that connections
 * can still pull together.
 */
export type LayoutNode = { id: string; group: string | null };
export type LayoutEdge = { from: string; to: string };
export type Point = { x: number; y: number };
export type GraphLayout = { positions: Map<string, Point>; width: number; height: number };

/** mulberry32: small, fast, seedable. */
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

/** FNV-1a hash of a string, for seeding from ids. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const NODE_SPACING = 120;
export const LAYOUT_PADDING = 100;

export function layoutGraph(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], opts: { seed?: number; iterations?: number } = {}): GraphLayout {
  const sorted = [...nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = sorted.length;
  const positions = new Map<string, Point>();
  if (n === 0) return { positions, width: LAYOUT_PADDING * 2, height: LAYOUT_PADDING * 2 };

  const rand = seededRandom(opts.seed ?? hashString(sorted.map((s) => s.id).join('|')));
  const side = Math.max(1, Math.ceil(Math.sqrt(n))) * NODE_SPACING;
  const k = NODE_SPACING * 0.9;

  const groups = [...new Set(sorted.map((s) => s.group ?? ''))].sort();
  const anchors = new Map<string, Point>();
  groups.forEach((g, i) => {
    const angle = (2 * Math.PI * i) / groups.length;
    const r = groups.length > 1 ? side * 0.32 : 0;
    anchors.set(g, { x: side / 2 + r * Math.cos(angle), y: side / 2 + r * Math.sin(angle) });
  });

  const index = new Map(sorted.map((s, i) => [s.id, i]));
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  sorted.forEach((s, i) => {
    const a = anchors.get(s.group ?? '')!;
    xs[i] = a.x + (rand() - 0.5) * side * 0.4;
    ys[i] = a.y + (rand() - 0.5) * side * 0.4;
  });
  const links = edges
    .map((e) => [index.get(e.from), index.get(e.to)] as const)
    .filter((l): l is readonly [number, number] => l[0] != null && l[1] != null && l[0] !== l[1]);

  const iterations = opts.iterations ?? Math.max(60, Math.min(300, Math.round(30000 / Math.max(1, n))));
  let temperature = side / 8;
  const cool = temperature / (iterations + 1);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);

  for (let it = 0; it < iterations; it++) {
    dx.fill(0);
    dy.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ddx = xs[i]! - xs[j]!;
        let ddy = ys[i]! - ys[j]!;
        let d2 = ddx * ddx + ddy * ddy;
        if (d2 < 0.01) {
          // Coincident nodes: separate them deterministically.
          ddx = 0.1 * (i - j);
          ddy = 0.1;
          d2 = ddx * ddx + ddy * ddy;
        }
        const f = (k * k) / d2;
        dx[i] = dx[i]! + ddx * f;
        dy[i] = dy[i]! + ddy * f;
        dx[j] = dx[j]! - ddx * f;
        dy[j] = dy[j]! - ddy * f;
      }
    }
    for (const [a, b] of links) {
      const ddx = xs[a]! - xs[b]!;
      const ddy = ys[a]! - ys[b]!;
      const d = Math.sqrt(ddx * ddx + ddy * ddy) || 0.01;
      const f = d / k;
      dx[a] = dx[a]! - ddx * f;
      dy[a] = dy[a]! - ddy * f;
      dx[b] = dx[b]! + ddx * f;
      dy[b] = dy[b]! + ddy * f;
    }
    for (let i = 0; i < n; i++) {
      const anchor = anchors.get(sorted[i]!.group ?? '')!;
      dx[i] = dx[i]! + (anchor.x - xs[i]!) * 0.05;
      dy[i] = dy[i]! + (anchor.y - ys[i]!) * 0.05;
      const len = Math.sqrt(dx[i]! * dx[i]! + dy[i]! * dy[i]!) || 1;
      const step = Math.min(len, temperature);
      xs[i] = xs[i]! + (dx[i]! / len) * step;
      ys[i] = ys[i]! + (dy[i]! / len) * step;
    }
    temperature = Math.max(1, temperature - cool);
  }

  // Repulsion between unconnected nodes outweighs the pull to their course
  // anchor, so sparse graphs settle far apart and would be drawn tiny. Scale
  // the result so the typical gap to the nearest neighbour is NODE_SPACING.
  if (n > 1) {
    let sum = 0;
    let closest = Infinity;
    for (let i = 0; i < n; i++) {
      let best = Infinity;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        best = Math.min(best, Math.hypot(xs[i]! - xs[j]!, ys[i]! - ys[j]!));
      }
      sum += best;
      closest = Math.min(closest, best);
    }
    const mean = sum / n;
    if (mean > 0.01) {
      // Never let the closest pair end up nearer than 60% of the spacing.
      const f = Math.max(NODE_SPACING / mean, (NODE_SPACING * 0.6) / Math.max(closest, 0.01));
      for (let i = 0; i < n; i++) {
        xs[i] = xs[i]! * f;
        ys[i] = ys[i]! * f;
      }
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, xs[i]!);
    minY = Math.min(minY, ys[i]!);
    maxX = Math.max(maxX, xs[i]!);
    maxY = Math.max(maxY, ys[i]!);
  }
  sorted.forEach((s, i) => {
    positions.set(s.id, { x: Math.round(xs[i]! - minX + LAYOUT_PADDING), y: Math.round(ys[i]! - minY + LAYOUT_PADDING) });
  });
  return { positions, width: Math.round(maxX - minX + LAYOUT_PADDING * 2), height: Math.round(maxY - minY + LAYOUT_PADDING * 2) };
}

/**
 * Line between two node circles of `radius`, stopping at their edges, with an
 * optional arrowhead (SVG points string) at the target.
 */
export function edgeSegment(a: Point, b: Point, radius: number, arrow: boolean, head = 8) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const tipX = b.x - ux * (radius + 2);
  const tipY = b.y - uy * (radius + 2);
  const baseX = tipX - ux * head;
  const baseY = tipY - uy * head;
  const nx = -uy * (head / 2);
  const ny = ux * (head / 2);
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    x1: r(a.x + ux * radius),
    y1: r(a.y + uy * radius),
    x2: r(arrow ? baseX : tipX),
    y2: r(arrow ? baseY : tipY),
    arrow: arrow ? `${r(tipX)},${r(tipY)} ${r(baseX + nx)},${r(baseY + ny)} ${r(baseX - nx)},${r(baseY - ny)}` : null,
  };
}

/** The node within `radius` of a point, nearest first; null when none. */
export function hitTest(positions: ReadonlyMap<string, Point>, x: number, y: number, radius: number): string | null {
  let best: string | null = null;
  let bestD = radius * radius;
  for (const [id, p] of positions) {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d <= bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}
