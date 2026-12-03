/**
 * Pure geometry for ink. Functions marked 'worklet' also run on the UI thread
 * inside gesture handlers; they only use plain numbers and arrays.
 * Point arrays are flat [x, y, pressure, x, y, pressure, ...].
 */
import type { BBox, InkStroke } from './types';

export function computeBBox(points: readonly number[]): BBox {
  'worklet';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (minX === Infinity) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

export function unionBBox(boxes: readonly BBox[]): BBox | null {
  if (!boxes.length) return null;
  let { minX, minY, maxX, maxY } = boxes[0]!;
  for (const b of boxes) {
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  return { minX, minY, maxX, maxY };
}

export function bboxIntersects(a: BBox, b: BBox, pad = 0): boolean {
  return a.minX - pad <= b.maxX && a.maxX + pad >= b.minX && a.minY - pad <= b.maxY && a.maxY + pad >= b.minY;
}

/** Squared distance from point (px,py) to segment (ax,ay)-(bx,by). */
export function distSqToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  'worklet';
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len > 0 ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx - px;
  const cy = ay + t * dy - py;
  return cx * cx + cy * cy;
}

/** True when a circle of radius r at (x,y) touches the stroke's centreline (padded by half its width). */
export function strokeHitsCircle(stroke: Pick<InkStroke, 'points' | 'bbox' | 'width'>, x: number, y: number, r: number): boolean {
  const reach = r + stroke.width / 2;
  const b = stroke.bbox;
  if (x < b.minX - reach || x > b.maxX + reach || y < b.minY - reach || y > b.maxY + reach) return false;
  const pts = stroke.points;
  const reachSq = reach * reach;
  if (pts.length === 3) {
    const dx = pts[0]! - x;
    const dy = pts[1]! - y;
    return dx * dx + dy * dy <= reachSq;
  }
  for (let i = 3; i < pts.length; i += 3) {
    if (distSqToSegment(x, y, pts[i - 3]!, pts[i - 2]!, pts[i]!, pts[i + 1]!) <= reachSq) return true;
  }
  return false;
}

/**
 * Inserts points so consecutive points are at most `spacing` apart. Positions
 * follow a Catmull-Rom spline through the original points, so curves keep
 * their shape instead of becoming polygons; pressure is interpolated linearly.
 */
export function resample(points: readonly number[], spacing: number): number[] {
  const n = points.length / 3;
  if (n <= 1) return points.slice();
  const px = (i: number) => points[Math.max(0, Math.min(n - 1, i)) * 3]!;
  const py = (i: number) => points[Math.max(0, Math.min(n - 1, i)) * 3 + 1]!;
  const out: number[] = [points[0]!, points[1]!, points[2]!];
  for (let i = 1; i < n; i++) {
    const x0 = px(i - 2), y0 = py(i - 2);
    const x1 = px(i - 1), y1 = py(i - 1);
    const x2 = px(i), y2 = py(i);
    const x3 = px(i + 1), y3 = py(i + 1);
    const ap = points[(i - 1) * 3 + 2]!;
    const bp = points[i * 3 + 2]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / spacing));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push(cr(x0, x1, x2, x3), cr(y0, y1, y2, y3), ap + (bp - ap) * t);
    }
  }
  return out;
}

/**
 * Partial eraser: removes the parts of the stroke within `r` of (x,y) and
 * returns the surviving pieces (each a flat point array with ≥ 2 points).
 * Returns null when the eraser does not touch the stroke.
 */
export function eraseFromStroke(
  stroke: Pick<InkStroke, 'points' | 'bbox' | 'width'>,
  x: number,
  y: number,
  r: number,
): number[][] | null {
  if (!strokeHitsCircle(stroke, x, y, r)) return null;
  const dense = resample(stroke.points, Math.max(0.5, r / 3));
  const reach = r + stroke.width / 2;
  const reachSq = reach * reach;
  const pieces: number[][] = [];
  let current: number[] = [];
  for (let i = 0; i < dense.length; i += 3) {
    const dx = dense[i]! - x;
    const dy = dense[i + 1]! - y;
    if (dx * dx + dy * dy <= reachSq) {
      if (current.length >= 6) pieces.push(current);
      current = [];
    } else {
      current.push(dense[i]!, dense[i + 1]!, dense[i + 2]!);
    }
  }
  if (current.length >= 6) pieces.push(current);
  return pieces;
}

/** Ray-casting point-in-polygon. `poly` is flat [x, y, x, y, ...]. */
export function pointInPolygon(x: number, y: number, poly: readonly number[]): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2]!;
    const yi = poly[i * 2 + 1]!;
    const xj = poly[j * 2]!;
    const yj = poly[j * 2 + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A stroke is lasso-selected when at least `threshold` of its points lie inside. */
export function strokeInLasso(stroke: Pick<InkStroke, 'points'>, poly: readonly number[], threshold = 0.6): boolean {
  if (poly.length < 6) return false;
  const pts = stroke.points;
  const n = pts.length / 3;
  const step = Math.max(1, Math.floor(n / 40));
  let inside = 0;
  let total = 0;
  for (let i = 0; i < n; i += step) {
    total++;
    if (pointInPolygon(pts[i * 3]!, pts[i * 3 + 1]!, poly)) inside++;
  }
  return total > 0 && inside / total >= threshold;
}

/** Applies x' = ox + (x - ox) * s + dx (same for y); pressure untouched. */
export function transformPoints(
  points: readonly number[],
  t: { dx: number; dy: number; scale: number; originX: number; originY: number },
): number[] {
  const out = new Array<number>(points.length);
  for (let i = 0; i < points.length; i += 3) {
    out[i] = t.originX + (points[i]! - t.originX) * t.scale + t.dx;
    out[i + 1] = t.originY + (points[i + 1]! - t.originY) * t.scale + t.dy;
    out[i + 2] = points[i + 2]!;
  }
  return out;
}

/** Shape tools produce ordinary strokes so erasers and lasso treat them like ink. */
export function shapePoints(
  shape: 'line' | 'rect' | 'ellipse',
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  pressure = 0.6,
): number[] {
  'worklet';
  if (shape === 'line') return [x0, y0, pressure, x1, y1, pressure];
  if (shape === 'rect') {
    return [x0, y0, pressure, x1, y0, pressure, x1, y1, pressure, x0, y1, pressure, x0, y0, pressure];
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = Math.abs(x1 - x0) / 2;
  const ry = Math.abs(y1 - y0) / 2;
  const out: number[] = [];
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    out.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, pressure);
  }
  return out;
}

/** Straightens an almost-straight freehand line to its endpoints (hold-to-straighten). */
export function isNearlyStraight(points: readonly number[], tolerance = 6): boolean {
  const n = points.length / 3;
  if (n < 3) return true;
  const ax = points[0]!;
  const ay = points[1]!;
  const bx = points[(n - 1) * 3]!;
  const by = points[(n - 1) * 3 + 1]!;
  if (Math.hypot(bx - ax, by - ay) < 20) return false;
  const tolSq = tolerance * tolerance;
  for (let i = 1; i < n - 1; i++) {
    if (distSqToSegment(points[i * 3]!, points[i * 3 + 1]!, ax, ay, bx, by) > tolSq) return false;
  }
  return true;
}

/** Rotates flat [x, y, p, ...] points by `angle` radians (clockwise on screen) about (cx, cy); pressure untouched. */
export function rotatePoints(points: readonly number[], angle: number, cx: number, cy: number): number[] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const out = new Array<number>(points.length);
  for (let i = 0; i < points.length; i += 3) {
    const dx = points[i]! - cx;
    const dy = points[i + 1]! - cy;
    out[i] = cx + dx * cos - dy * sin;
    out[i + 1] = cy + dx * sin + dy * cos;
    out[i + 2] = points[i + 2]!;
  }
  return out;
}

/** Rotates one point about (cx, cy). */
export function rotatePoint(x: number, y: number, angle: number, cx: number, cy: number): [number, number] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

type Box = { x: number; y: number; width: number; height: number; rotation: number };

/** Corners of a (possibly rotated) box, flat [x, y, ...] clockwise from the top left. */
export function boxCorners(b: Box): number[] {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const out: number[] = [];
  for (const [x, y] of [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x + b.width, b.y + b.height],
    [b.x, b.y + b.height],
  ] as const) {
    const [rx, ry] = b.rotation ? rotatePoint(x, y, b.rotation, cx, cy) : [x, y];
    out.push(rx, ry);
  }
  return out;
}

/** Axis-aligned bounds of a (possibly rotated) box. */
export function boxBBox(b: Box): BBox {
  const c = boxCorners(b);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < c.length; i += 2) {
    minX = Math.min(minX, c[i]!);
    maxX = Math.max(maxX, c[i]!);
    minY = Math.min(minY, c[i + 1]!);
    maxY = Math.max(maxY, c[i + 1]!);
  }
  return { minX, minY, maxX, maxY };
}

/** True when (x, y) lies inside a (possibly rotated) box. */
export function boxContains(b: Box, x: number, y: number): boolean {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const [lx, ly] = b.rotation ? rotatePoint(x, y, -b.rotation, cx, cy) : [x, y];
  return lx >= b.x && lx <= b.x + b.width && ly >= b.y && ly <= b.y + b.height;
}

/** Normalises an angle to (-π, π]. */
export function normalizeAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r <= -Math.PI) r += Math.PI * 2;
  if (r > Math.PI) r -= Math.PI * 2;
  return r;
}
