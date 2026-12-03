import type { CompiledFn, Scope } from './expression';

/** Visible world rectangle of a plot. */
export type Viewport = { xMin: number; xMax: number; yMin: number; yMax: number };

/** Upper bound on samples for any one curve, so sliders stay at frame rate. */
export const MAX_SAMPLES = 2000;

/** Tick spacing of 1, 2 or 5 times a power of ten giving about `target` ticks. */
export function niceStep(span: number, target = 8): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
}

export function ticks(min: number, max: number, target = 8): number[] {
  const step = niceStep(max - min, target);
  const out: number[] = [];
  const start = Math.ceil(min / step) * step;
  for (let v = start, k = 0; v <= max + step * 1e-9 && k < 200; k++, v = start + k * step) {
    out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  return out;
}

/** Short label for a tick or readout: no trailing zeros, exponent for extremes. */
export function formatNumber(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? 'undefined' : v > 0 ? 'inf' : '-inf';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-4) return v.toExponential(Math.max(0, digits - 2)).replace('e+', 'e');
  const s = v.toPrecision(digits);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Zoom about a world point by `factor` (> 1 zooms out). */
export function zoomViewport(v: Viewport, factor: number, cx: number, cy: number): Viewport {
  const f = Math.min(10, Math.max(0.1, factor));
  const next = {
    xMin: cx - (cx - v.xMin) * f,
    xMax: cx + (v.xMax - cx) * f,
    yMin: cy - (cy - v.yMin) * f,
    yMax: cy + (v.yMax - cy) * f,
  };
  const w = next.xMax - next.xMin;
  const h = next.yMax - next.yMin;
  // Keep zoom within a sane window so ticks and sampling stay meaningful.
  if (w < 1e-6 || h < 1e-6 || w > 1e7 || h > 1e7) return v;
  return next;
}

export function panViewport(v: Viewport, dx: number, dy: number): Viewport {
  return { xMin: v.xMin + dx, xMax: v.xMax + dx, yMin: v.yMin + dy, yMax: v.yMax + dy };
}

/**
 * Samples y = f(x) across [x0, x1] as flat [x, y, ...]. A NaN pair marks a
 * break: undefined points, and jumps across an asymptote (a sign change with
 * a jump far larger than the visible height, as in tan x).
 */
export function sampleFunction(
  f: CompiledFn,
  scope: Record<string, number>,
  variable: string,
  x0: number,
  x1: number,
  samples: number,
  visibleHeight: number,
): number[] {
  const n = Math.max(2, Math.min(MAX_SAMPLES, Math.floor(samples)));
  const out: number[] = [];
  const s: Record<string, number> = { ...scope };
  let prev = NaN;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    s[variable] = x;
    const y = f(s);
    if (!Number.isFinite(y)) {
      out.push(NaN, NaN);
      prev = NaN;
      continue;
    }
    if (Number.isFinite(prev) && Math.sign(y) !== Math.sign(prev) && Math.abs(y - prev) > visibleHeight * 4) {
      out.push(NaN, NaN);
    }
    out.push(x, y);
    prev = y;
  }
  return out;
}

/** Samples a parametric curve (x(t), y(t)) as flat [x, y, ...]. */
export function sampleParametric(
  fx: CompiledFn,
  fy: CompiledFn,
  scope: Scope,
  variable: string,
  t0: number,
  t1: number,
  samples: number,
): number[] {
  const n = Math.max(2, Math.min(MAX_SAMPLES, Math.floor(samples)));
  const out: number[] = [];
  const s: Record<string, number> = { ...scope };
  for (let i = 0; i <= n; i++) {
    s[variable] = t0 + ((t1 - t0) * i) / n;
    const x = fx(s);
    const y = fy(s);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push(x, y);
    else out.push(NaN, NaN);
  }
  return out;
}

/** Samples r(theta) as Cartesian points. Negative r is drawn through the origin, the usual convention. */
export function samplePolar(fr: CompiledFn, scope: Scope, t0: number, t1: number, samples: number): number[] {
  const n = Math.max(2, Math.min(MAX_SAMPLES, Math.floor(samples)));
  const out: number[] = [];
  const s: Record<string, number> = { ...scope };
  for (let i = 0; i <= n; i++) {
    const th = t0 + ((t1 - t0) * i) / n;
    s.theta = th;
    const r = fr(s);
    if (Number.isFinite(r)) out.push(r * Math.cos(th), r * Math.sin(th));
    else out.push(NaN, NaN);
  }
  return out;
}

/**
 * Arrow segments for a vector field on a grid, flat [x1, y1, x2, y2, ...],
 * scaled so the longest arrow spans `cellFraction` of a cell. Arrow length
 * is proportional to magnitude; zero vectors are skipped.
 */
export function vectorFieldArrows(
  field: (x: number, y: number) => [number, number],
  v: Viewport,
  columns: number,
  rows: number,
  cellFraction = 0.85,
): number[] {
  const cols = Math.max(2, Math.min(40, columns));
  const rws = Math.max(2, Math.min(40, rows));
  const dx = (v.xMax - v.xMin) / cols;
  const dy = (v.yMax - v.yMin) / rws;
  const raw: number[] = [];
  let maxMag = 0;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rws; j++) {
      const x = v.xMin + (i + 0.5) * dx;
      const y = v.yMin + (j + 0.5) * dy;
      const [u, w] = field(x, y);
      if (!Number.isFinite(u) || !Number.isFinite(w)) continue;
      // Normalise per axis so arrows are measured in cells, not world units.
      const mag = Math.hypot(u / dx, w / dy);
      if (mag === 0) continue;
      maxMag = Math.max(maxMag, mag);
      raw.push(x, y, u, w);
    }
  }
  const out: number[] = [];
  if (maxMag === 0) return out;
  const k = cellFraction / maxMag;
  for (let a = 0; a < raw.length; a += 4) {
    const x = raw[a]!;
    const y = raw[a + 1]!;
    const hx = (raw[a + 2]! * k) / 2;
    const hy = (raw[a + 3]! * k) / 2;
    out.push(x - hx, y - hy, x + hx, y + hy);
  }
  return out;
}

/** Min and max of finite y values in a flat [x, y, ...] list, padded by 8%. */
export function yExtent(points: readonly number[], fallback: [number, number] = [-1, 1]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 1; i < points.length; i += 2) {
    const y = points[i]!;
    if (Number.isFinite(y)) {
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
  }
  if (!Number.isFinite(lo)) return fallback;
  if (hi - lo < 1e-9) {
    const pad = Math.max(1, Math.abs(hi)) * 0.5;
    return [lo - pad, hi + pad];
  }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

/**
 * Widens one axis so a world unit has the same length on both axes for a
 * canvas of `width` x `height` pixels (circles stay round).
 */
export function fitAspect(v: Viewport, width: number, height: number): Viewport {
  if (!(width > 0) || !(height > 0)) return v;
  const w = v.xMax - v.xMin;
  const h = v.yMax - v.yMin;
  const target = width / height;
  if (w / h > target) {
    const nh = w / target;
    const cy = (v.yMin + v.yMax) / 2;
    return { ...v, yMin: cy - nh / 2, yMax: cy + nh / 2 };
  }
  const nw = h * target;
  const cx = (v.xMin + v.xMax) / 2;
  return { ...v, xMin: cx - nw / 2, xMax: cx + nw / 2 };
}

export function viewportFromRanges(x: { min: number; max: number }, y: { min: number; max: number }): Viewport {
  return { xMin: x.min, xMax: x.max, yMin: y.min, yMax: y.max };
}

/**
 * Slope field for y' = f(t, y): short segments of equal on-screen length
 * (`cellFraction` of a cell) through grid points, flat [x1, y1, x2, y2, ...].
 */
export function slopeField(
  f: (t: number, y: number) => number,
  v: Viewport,
  columns: number,
  rows: number,
  cellFraction = 0.6,
): number[] {
  const cols = Math.max(2, Math.min(40, columns));
  const rws = Math.max(2, Math.min(40, rows));
  const dx = (v.xMax - v.xMin) / cols;
  const dy = (v.yMax - v.yMin) / rws;
  const out: number[] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rws; j++) {
      const t = v.xMin + (i + 0.5) * dx;
      const y = v.yMin + (j + 0.5) * dy;
      const s = f(t, y);
      if (!Number.isFinite(s)) continue;
      // Direction (1, s) measured in cells, then scaled to a fixed length.
      const cx = 1 / dx;
      const cy = s / dy;
      const n = Math.hypot(cx, cy);
      const hx = ((cx / n) * cellFraction * dx) / 2;
      const hy = ((cy / n) * cellFraction * dy) / 2;
      out.push(t - hx, y - hy, t + hx, y + hy);
    }
  }
  return out;
}
