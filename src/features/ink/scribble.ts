/**
 * Scribble to erase: a quick back-and-forth zig-zag drawn over ink removes
 * the ink underneath instead of adding a scribble. Runs once on the JS
 * thread when a pen stroke ends. Point arrays are flat [x, y, pressure, ...].
 *
 * Detection is deliberately strict, because erasing by mistake is worse than
 * keeping a scribble (which undo or the eraser remove in one step):
 *  - the stroke reverses direction along its main axis at least
 *    `MIN_REVERSALS` times (four passes), each pass covering a good part of
 *    the extent;
 *  - its path is several times longer than its extent;
 *  - it actually covers existing ink (checked separately by scribbleTargets).
 * Ordinary handwriting ("mmm", "www", zig-zag letters) moves steadily along
 * its main axis, so it has almost no reversals along that axis.
 */
import type { BBox, InkStroke } from './types';

const MIN_POINTS = 12;
const MIN_REVERSALS = 3;
/** A reversal only counts once the pen has travelled this share of the extent the other way. */
const HYSTERESIS = 0.35;
const MIN_LENGTH_RATIO = 3;

export type ScribbleInfo = { bbox: BBox; reversals: number; lengthRatio: number };

/** Principal axis angle of the points (radians), from their covariance. */
function principalAngle(points: readonly number[]): number {
  const n = points.length / 3;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += points[i * 3]!;
    my += points[i * 3 + 1]!;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = points[i * 3]! - mx;
    const dy = points[i * 3 + 1]! - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  return 0.5 * Math.atan2(2 * sxy, sxx - syy);
}

/** Measures how scribble-like a stroke is. */
export function scribbleInfo(points: readonly number[]): ScribbleInfo | null {
  const n = points.length / 3;
  if (n < MIN_POINTS) return null;
  const angle = principalAngle(points);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let minT = Infinity;
  let maxT = -Infinity;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let length = 0;
  for (let i = 0; i < n; i++) {
    const x = points[i * 3]!;
    const y = points[i * 3 + 1]!;
    const t = x * c + y * s;
    minT = Math.min(minT, t);
    maxT = Math.max(maxT, t);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    if (i) length += Math.hypot(x - points[(i - 1) * 3]!, y - points[(i - 1) * 3 + 1]!);
  }
  const extent = maxT - minT;
  if (extent < 12) return null;
  const threshold = extent * HYSTERESIS;
  // Count turns along the main axis; the first pass only sets the direction.
  let reversals = 0;
  let dir = 0;
  const t0 = points[0]! * c + points[1]! * s;
  let hi = t0;
  let lo = t0;
  let pivot = t0;
  for (let i = 1; i < n; i++) {
    const t = points[i * 3]! * c + points[i * 3 + 1]! * s;
    if (dir === 0) {
      hi = Math.max(hi, t);
      lo = Math.min(lo, t);
      if (hi - t >= threshold) {
        dir = -1;
        pivot = t;
      } else if (t - lo >= threshold) {
        dir = 1;
        pivot = t;
      }
    } else if (dir > 0) {
      if (t > pivot) pivot = t;
      else if (pivot - t >= threshold) {
        reversals++;
        dir = -1;
        pivot = t;
      }
    } else if (t < pivot) {
      pivot = t;
    } else if (t - pivot >= threshold) {
      reversals++;
      dir = 1;
      pivot = t;
    }
  }
  return { bbox: { minX, minY, maxX, maxY }, reversals, lengthRatio: length / extent };
}

export function isScribble(points: readonly number[]): boolean {
  const info = scribbleInfo(points);
  return !!info && info.reversals >= MIN_REVERSALS && info.lengthRatio >= MIN_LENGTH_RATIO;
}

/**
 * Strokes a scribble erases: those mostly inside the scribble's bounds (at
 * least 60% of their points, with a small margin) that the scribble also
 * passes close to. A long line that merely crosses the scribble survives.
 */
export function scribbleTargets(scribble: readonly number[], strokes: readonly InkStroke[], margin = 6): InkStroke[] {
  const info = scribbleInfo(scribble);
  if (!info) return [];
  const b = info.bbox;
  const box = { minX: b.minX - margin, minY: b.minY - margin, maxX: b.maxX + margin, maxY: b.maxY + margin };
  const out: InkStroke[] = [];
  for (const s of strokes) {
    if (s.bbox.maxX < box.minX || s.bbox.minX > box.maxX || s.bbox.maxY < box.minY || s.bbox.minY > box.maxY) continue;
    const n = s.points.length / 3;
    const step = Math.max(1, Math.floor(n / 40));
    let inside = 0;
    let total = 0;
    let near = false;
    const reach = s.width / 2 + margin * 2;
    for (let i = 0; i < n; i += step) {
      const x = s.points[i * 3]!;
      const y = s.points[i * 3 + 1]!;
      total++;
      if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) inside++;
      if (!near) near = nearPath(scribble, x, y, reach);
    }
    if (total && inside / total >= 0.6 && near) out.push(s);
  }
  return out;
}

function nearPath(points: readonly number[], x: number, y: number, reach: number): boolean {
  const r2 = reach * reach;
  for (let i = 3; i < points.length; i += 3) {
    const ax = points[i - 3]!;
    const ay = points[i - 2]!;
    const bx = points[i]!;
    const by = points[i + 1]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    let t = len > 0 ? ((x - ax) * dx + (y - ay) * dy) / len : 0;
    t = Math.max(0, Math.min(1, t));
    const ex = ax + t * dx - x;
    const ey = ay + t * dy - y;
    if (ex * ex + ey * ey <= r2) return true;
  }
  return false;
}
