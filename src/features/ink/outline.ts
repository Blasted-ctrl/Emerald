/**
 * Variable-width stroke outlines. A stroke's centreline points and pressures
 * become a closed polygon whose half-width at each point follows pressure,
 * with round caps. Runs on the UI thread for the live stroke ('worklet') and
 * on the JS thread for committed strokes, so both look identical.
 *
 * Note: the worklet Babel transform turns 'worklet' function declarations
 * into constants, so helpers must be declared before the functions using them.
 */
import type { InkTool } from './types';

export type OutlineOptions = {
  tool: InkTool;
  width: number;
};

/** Pressure → width multiplier per tool. */
export function widthFor(tool: InkTool, base: number, pressure: number): number {
  'worklet';
  const p = Math.max(0, Math.min(1, pressure));
  if (tool === 'highlighter') return base;
  if (tool === 'pencil') return base * (0.55 + 0.45 * p);
  // Pen: thin at light pressure, full at firm pressure.
  return base * (0.3 + 0.7 * Math.pow(p, 0.75));
}

/** Unit direction pointing out of the stroke at its start (false) or end (true). */
export function endDirection(points: readonly number[], n: number, atEnd: boolean): [number, number] {
  'worklet';
  const a = atEnd ? n - 2 : 1;
  const b = atEnd ? n - 1 : 0;
  const dx = points[b * 3]! - points[a * 3]!;
  const dy = points[b * 3 + 1]! - points[a * 3 + 1]!;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return [atEnd ? 1 : -1, 0];
  return [dx / len, dy / len];
}

/**
 * Appends a half circle of radius r around (cx, cy), sweeping from the left
 * normal of `dir`, through `dir`, to the right normal.
 */
export function appendCap(out: number[], cx: number, cy: number, r: number, dir: [number, number], steps: number): void {
  'worklet';
  const dx = dir[0];
  const dy = dir[1];
  const lx = -dy;
  const ly = dx;
  for (let s = 1; s < steps; s++) {
    const a = (s / steps) * Math.PI;
    const c = Math.cos(a);
    const si = Math.sin(a);
    out.push(cx + (lx * c + dx * si) * r, cy + (ly * c + dy * si) * r);
  }
}

/**
 * Returns the outline polygon as flat [x, y, ...]. One point becomes a dot.
 * Widths are lightly smoothed so pressure noise does not ripple the edge.
 */
export function strokeOutline(points: readonly number[], opts: OutlineOptions): number[] {
  'worklet';
  const n = Math.floor(points.length / 3);
  if (n === 0) return [];
  const half: number[] = new Array(n);
  for (let i = 0; i < n; i++) half[i] = widthFor(opts.tool, opts.width, points[i * 3 + 2]!) / 2;
  if (n > 2) {
    const copy = half.slice();
    for (let i = 1; i < n - 1; i++) half[i] = (copy[i - 1]! + copy[i]! * 2 + copy[i + 1]!) / 4;
  }

  const capSteps = 8;
  if (n === 1) {
    const out: number[] = [];
    // A tap leaves a visible dot, slightly heavier than a stroke of the same pressure.
    const r = Math.max(half[0]!, opts.width * 0.45, 0.5);
    for (let s = 0; s < capSteps * 2; s++) {
      const a = (s / (capSteps * 2)) * Math.PI * 2;
      out.push(points[0]! + Math.cos(a) * r, points[1]! + Math.sin(a) * r);
    }
    return out;
  }

  const left: number[] = [];
  const right: number[] = [];
  let lastNx = 0;
  let lastNy = -1;
  for (let i = 0; i < n; i++) {
    const prev = Math.max(0, i - 1);
    const next = Math.min(n - 1, i + 1);
    let tx = points[next * 3]! - points[prev * 3]!;
    let ty = points[next * 3 + 1]! - points[prev * 3 + 1]!;
    const len = Math.hypot(tx, ty);
    let nx = lastNx;
    let ny = lastNy;
    if (len > 1e-6) {
      tx /= len;
      ty /= len;
      nx = -ty;
      ny = tx;
      lastNx = nx;
      lastNy = ny;
    }
    const x = points[i * 3]!;
    const y = points[i * 3 + 1]!;
    const h = half[i]!;
    left.push(x + nx * h, y + ny * h);
    right.push(x - nx * h, y - ny * h);
  }

  const out: number[] = [];
  for (let i = 0; i < left.length; i++) out.push(left[i]!);
  appendCap(out, points[(n - 1) * 3]!, points[(n - 1) * 3 + 1]!, half[n - 1]!, endDirection(points, n, true), capSteps);
  for (let i = right.length - 2; i >= 0; i -= 2) out.push(right[i]!, right[i + 1]!);
  appendCap(out, points[0]!, points[1]!, half[0]!, endDirection(points, n, false), capSteps);
  return out;
}

/**
 * Light input smoothing for live digitizer samples: moves the new point a
 * fraction of the way from the previous smoothed point. Reduces jitter
 * without the lag of heavier filters.
 */
export function smoothPoint(prevX: number, prevY: number, x: number, y: number, amount: number): [number, number] {
  'worklet';
  const k = 1 - amount;
  return [prevX + (x - prevX) * k, prevY + (y - prevY) * k];
}
