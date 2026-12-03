/**
 * Shape assistance: "hold to straighten" recognises a freehand stroke as a
 * line, an open polyline, a triangle, a rectangle (or other quadrilateral)
 * or an ellipse, and the ruler projects ink onto its edge.
 *
 * Everything here is a worklet: it runs on the UI thread inside the drawing
 * gesture, once per snap (never per frame), using plain numbers and arrays.
 * Point arrays are flat [x, y, pressure, ...].
 */

export type ShapeKind = 'line' | 'polyline' | 'triangle' | 'rectangle' | 'quad' | 'ellipse';

/** Squared distance from (px, py) to segment a-b (local copy so this file has no imports inside worklets). */
function segDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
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

/**
 * Ramer–Douglas–Peucker on flat [x, y, ...] pairs. Returns the indices
 * (into the pair list) of the vertices kept, in order. Iterative, so a long
 * stroke cannot overflow the stack.
 */
export function simplifyIndices(xy: readonly number[], epsilon: number): number[] {
  'worklet';
  const n = xy.length / 2;
  if (n <= 2) {
    const all: number[] = [];
    for (let i = 0; i < n; i++) all.push(i);
    return all;
  }
  const keep = new Array<boolean>(n).fill(false);
  keep[0] = true;
  keep[n - 1] = true;
  const stack: number[] = [0, n - 1];
  const epsSq = epsilon * epsilon;
  while (stack.length) {
    const b = stack.pop()!;
    const a = stack.pop()!;
    let best = -1;
    let bestD = epsSq;
    for (let i = a + 1; i < b; i++) {
      const d = segDistSq(xy[i * 2]!, xy[i * 2 + 1]!, xy[a * 2]!, xy[a * 2 + 1]!, xy[b * 2]!, xy[b * 2 + 1]!);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = true;
      stack.push(a, best, best, b);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

/** Turning angle (radians, 0..π) at b on the path a→b→c. */
function turn(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  'worklet';
  const a1 = Math.atan2(by - ay, bx - ax);
  const a2 = Math.atan2(cy - by, cx - bx);
  let d = Math.abs(a2 - a1);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

/** Drops vertices of a closed polygon where the outline barely turns (they lie on an edge). */
function dropFlatCorners(poly: number[], minTurn: number): number[] {
  'worklet';
  let pts = poly.slice();
  let changed = true;
  while (changed && pts.length / 2 > 3) {
    changed = false;
    const n = pts.length / 2;
    for (let i = 0; i < n; i++) {
      const p = (i - 1 + n) % n;
      const q = (i + 1) % n;
      if (turn(pts[p * 2]!, pts[p * 2 + 1]!, pts[i * 2]!, pts[i * 2 + 1]!, pts[q * 2]!, pts[q * 2 + 1]!) < minTurn) {
        pts.splice(i * 2, 2);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

function withPressure(xy: readonly number[], pressure: number): number[] {
  'worklet';
  const out: number[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push(xy[i]!, xy[i + 1]!, pressure);
  return out;
}

/** Closed polygon points (first vertex repeated at the end). */
function closedPolygon(xy: readonly number[], pressure: number): number[] {
  'worklet';
  const out = withPressure(xy, pressure);
  out.push(xy[0]!, xy[1]!, pressure);
  return out;
}

function medianPressure(points: readonly number[]): number {
  'worklet';
  const ps: number[] = [];
  for (let i = 2; i < points.length; i += 3) ps.push(points[i]!);
  if (!ps.length) return 0.5;
  ps.sort((a, b) => a - b);
  return ps[Math.floor(ps.length / 2)]!;
}

export type RecognizedShape = { kind: ShapeKind; points: number[] };

/**
 * Recognises a freehand stroke. Returns null when nothing fits well enough,
 * in which case the stroke is kept as drawn.
 */
export function recognizeShape(points: readonly number[]): RecognizedShape | null {
  'worklet';
  const n = points.length / 3;
  if (n < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const xy: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = points[i * 3]!;
    const y = points[i * 3 + 1]!;
    xy.push(x, y);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 12) return null;
  const pressure = medianPressure(points);
  const x0 = xy[0]!;
  const y0 = xy[1]!;
  const x1 = xy[(n - 1) * 2]!;
  const y1 = xy[(n - 1) * 2 + 1]!;
  const gap = Math.hypot(x1 - x0, y1 - y0);
  const closed = n >= 8 && gap < Math.max(14, diag * 0.2);

  if (!closed) {
    const idx = simplifyIndices(xy, Math.max(3, diag * 0.05));
    if (idx.length === 2) return { kind: 'line', points: [x0, y0, pressure, x1, y1, pressure] };
    if (idx.length <= 4) {
      const out: number[] = [];
      for (const i of idx) out.push(xy[i * 2]!, xy[i * 2 + 1]!, pressure);
      return { kind: 'polyline', points: out };
    }
    return null;
  }

  // Closed shapes: corners from a simplified outline, without the repeated end point.
  const idx = simplifyIndices(xy, Math.max(4, diag * 0.06));
  let poly: number[] = [];
  for (const i of idx) poly.push(xy[i * 2]!, xy[i * 2 + 1]!);
  if (poly.length >= 4 && Math.hypot(poly[poly.length - 2]! - poly[0]!, poly[poly.length - 1]! - poly[1]!) < Math.max(14, diag * 0.2)) {
    poly.splice(poly.length - 2, 2);
  }
  poly = dropFlatCorners(poly, 0.45);
  const corners = poly.length / 2;

  // Ellipse fit: mean deviation from the bbox-inscribed ellipse.
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);
  let err = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xy[i * 2]! - cx) / rx;
    const dy = (xy[i * 2 + 1]! - cy) / ry;
    err += Math.abs(Math.sqrt(dx * dx + dy * dy) - 1);
  }
  err /= n;

  if (corners === 3) return { kind: 'triangle', points: closedPolygon(poly, pressure) };
  if (corners === 4) {
    // Near right angles and edges close to the axes: a clean axis-aligned rectangle.
    let square = true;
    let axisAligned = true;
    for (let i = 0; i < 4; i++) {
      const p = (i + 3) % 4;
      const q = (i + 1) % 4;
      const t = turn(poly[p * 2]!, poly[p * 2 + 1]!, poly[i * 2]!, poly[i * 2 + 1]!, poly[q * 2]!, poly[q * 2 + 1]!);
      if (Math.abs(t - Math.PI / 2) > 0.35) square = false;
      const a = Math.atan2(poly[q * 2 + 1]! - poly[i * 2 + 1]!, poly[q * 2]! - poly[i * 2]!);
      const off = Math.abs(((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2));
      if (Math.min(off, Math.PI / 2 - off) > 0.21) axisAligned = false;
    }
    if (square && axisAligned) {
      return {
        kind: 'rectangle',
        points: closedPolygon([minX, minY, maxX, minY, maxX, maxY, minX, maxY], pressure),
      };
    }
    // A round shape can simplify to four points; prefer the ellipse when it fits well.
    if (err > 0.09) return { kind: 'quad', points: closedPolygon(poly, pressure) };
  }
  if (err < 0.16) {
    const out: number[] = [];
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      out.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, pressure);
    }
    return { kind: 'ellipse', points: out };
  }
  return null;
}

/**
 * Projects (x, y) onto the line through (ex, ey) with direction angle `angle`
 * (radians). Returns the distance along the line from (ex, ey).
 */
export function projectOnLine(x: number, y: number, ex: number, ey: number, angle: number): number {
  'worklet';
  return (x - ex) * Math.cos(angle) + (y - ey) * Math.sin(angle);
}

/**
 * Which long edge of the ruler a point is next to: +1 (the edge on the
 * normal's side), -1 (the other edge) or 0 (neither, or on the ruler body).
 * The ruler is centred on (rx, ry), `length` long and `width` wide, turned
 * by `angle`. `reach` is how far outside an edge still snaps.
 */
export function rulerEdgeAt(
  x: number,
  y: number,
  rx: number,
  ry: number,
  angle: number,
  length: number,
  width: number,
  reach: number,
): number {
  'worklet';
  const along = (x - rx) * Math.cos(angle) + (y - ry) * Math.sin(angle);
  const across = -(x - rx) * Math.sin(angle) + (y - ry) * Math.cos(angle);
  if (Math.abs(along) > length / 2 + reach) return 0;
  const half = width / 2;
  if (across > half && across <= half + reach) return 1;
  if (across < -half && across >= -half - reach) return -1;
  return 0;
}

/** Where on the ruler a point is: 0 outside, 1 on the body, 2 on the rotate knob. */
export function rulerPartAt(
  x: number,
  y: number,
  rx: number,
  ry: number,
  angle: number,
  length: number,
  width: number,
  knobRadius: number,
): number {
  'worklet';
  const along = (x - rx) * Math.cos(angle) + (y - ry) * Math.sin(angle);
  const across = -(x - rx) * Math.sin(angle) + (y - ry) * Math.cos(angle);
  const knob = length / 2 - width / 2;
  if (Math.hypot(along - knob, across) <= knobRadius) return 2;
  if (Math.abs(along) <= length / 2 && Math.abs(across) <= width / 2) return 1;
  return 0;
}

/** Point on the ruler edge `side` (±1) closest to (x, y): returns [x, y]. */
export function snapToRulerEdge(
  x: number,
  y: number,
  rx: number,
  ry: number,
  angle: number,
  width: number,
  side: number,
): [number, number] {
  'worklet';
  const nx = -Math.sin(angle);
  const ny = Math.cos(angle);
  const ex = rx + nx * side * (width / 2);
  const ey = ry + ny * side * (width / 2);
  const t = (x - ex) * Math.cos(angle) + (y - ey) * Math.sin(angle);
  return [ex + Math.cos(angle) * t, ey + Math.sin(angle) * t];
}

/** Snaps an angle to the nearest 15° when within `tolerance` radians of it. */
export function snapAngle(angle: number, tolerance = 0.035): number {
  'worklet';
  const step = Math.PI / 12;
  const nearest = Math.round(angle / step) * step;
  return Math.abs(angle - nearest) <= tolerance ? nearest : angle;
}

/**
 * Collapses a ruler-guided stroke to a straight segment between its extreme
 * points along the edge, keeping the mean pressure.
 */
export function straightenAlong(points: readonly number[], angle: number): number[] {
  'worklet';
  const n = points.length / 3;
  if (n < 2) return points.slice();
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let lo = 0;
  let hi = 0;
  let loT = Infinity;
  let hiT = -Infinity;
  let p = 0;
  for (let i = 0; i < n; i++) {
    const t = points[i * 3]! * c + points[i * 3 + 1]! * s;
    if (t < loT) {
      loT = t;
      lo = i;
    }
    if (t > hiT) {
      hiT = t;
      hi = i;
    }
    p += points[i * 3 + 2]!;
  }
  p /= n;
  const a = Math.min(lo, hi);
  const b = Math.max(lo, hi);
  return [points[a * 3]!, points[a * 3 + 1]!, p, points[b * 3]!, points[b * 3 + 1]!, p];
}
