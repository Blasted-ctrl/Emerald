import { simpsonRule } from './fourier';

/**
 * Convolution y(t) = ∫ x(τ) h(t - τ) dτ of simple signals that start at
 * t = 0, and the discrete version for number lists. The continuous integral
 * is done with Simpson's rule between the points where either signal has a
 * jump or a corner, so each piece is smooth and the result is accurate to
 * about 1e-9; closed forms are given for the pairs that have short ones.
 */

export type SignalShape = 'rect' | 'exp' | 'triangle';

/** The exponential is cut off after this many time constants (e^-12 ≈ 6e-6). */
export const EXP_CUTOFF = 12;

export const SHAPE_LABELS: Record<SignalShape, string> = {
  rect: 'Rectangle',
  exp: 'Exponential',
  triangle: 'Triangle',
};

/** Height-1 rectangle on [0, w), e^(-t/w) on [0, 12w), or a height-1 triangle on [0, w] peaking at w/2. */
export function shapeValue(shape: SignalShape, w: number, t: number): number {
  if (t < 0) return 0;
  switch (shape) {
    case 'rect':
      return t < w ? 1 : 0;
    case 'exp':
      return t < EXP_CUTOFF * w ? Math.exp(-t / w) : 0;
    case 'triangle':
      return t <= w ? 1 - Math.abs((2 * t) / w - 1) : 0;
  }
}

/** Length of the non-zero part. */
export function shapeLength(shape: SignalShape, w: number): number {
  return shape === 'exp' ? EXP_CUTOFF * w : w;
}

/** Points where the shape has a jump or a corner. */
function shapeBreaks(shape: SignalShape, w: number): number[] {
  return shape === 'triangle' ? [0, w / 2, w] : [0, shapeLength(shape, w)];
}

export function shapeArea(shape: SignalShape, w: number): number {
  switch (shape) {
    case 'rect':
      return w;
    case 'exp':
      return w * (1 - Math.exp(-EXP_CUTOFF));
    case 'triangle':
      return w / 2;
  }
}

export type ConvolutionPair = { x: SignalShape; wx: number; h: SignalShape; wh: number };

/** Simpson intervals per smooth piece. */
const PIECE_INTERVALS = 24;

/** y(t) for one t. */
export function convolveAt(p: ConvolutionPair, t: number, intervals = PIECE_INTERVALS): number {
  const lo = Math.max(0, t - shapeLength(p.h, p.wh));
  const hi = Math.min(t, shapeLength(p.x, p.wx));
  if (!(hi > lo)) return 0;
  const cuts = new Set<number>([lo, hi]);
  for (const b of shapeBreaks(p.x, p.wx)) if (b > lo && b < hi) cuts.add(b);
  for (const b of shapeBreaks(p.h, p.wh)) {
    const tau = t - b;
    if (tau > lo && tau < hi) cuts.add(tau);
  }
  const pts = [...cuts].sort((a, b) => a - b);
  // Evaluate inside each piece with the limits nudged inwards so a jump never lands on a node.
  let y = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (b - a < 1e-14) continue;
    const eps = (b - a) * 1e-12;
    const f = (tau: number) => {
      const s = Math.min(b - eps, Math.max(a + eps, tau));
      return shapeValue(p.x, p.wx, s) * shapeValue(p.h, p.wh, t - s);
    };
    y += simpsonRule(f, a, b, intervals);
  }
  return y;
}

/** Duration of y: the two lengths added. */
export function convolutionLength(p: ConvolutionPair): number {
  return shapeLength(p.x, p.wx) + shapeLength(p.h, p.wh);
}

/** Flat [t, y, ...] at `points` + 1 times across [t0, t1]. */
export function convolveCurve(p: ConvolutionPair, t0: number, t1: number, points: number): number[] {
  const n = Math.max(2, Math.min(2000, Math.floor(points)));
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    out.push(t, convolveAt(p, t));
  }
  return out;
}

/**
 * Closed form where it is short (rect, exp pairs), ignoring the exponential's
 * cut-off; null otherwise.
 */
export function convolutionExact(p: ConvolutionPair, t: number): number | null {
  if (t <= 0) return 0;
  const { x, h } = p;
  if (x === 'rect' && h === 'rect') return Math.max(0, Math.min(t, p.wx) - Math.max(0, t - p.wh));
  if ((x === 'exp' && h === 'rect') || (x === 'rect' && h === 'exp')) {
    const tau = x === 'exp' ? p.wx : p.wh;
    const w = x === 'rect' ? p.wx : p.wh;
    return tau * (Math.exp(-Math.max(0, t - w) / tau) - Math.exp(-t / tau));
  }
  if (x === 'exp' && h === 'exp') {
    const a = p.wx;
    const b = p.wh;
    if (Math.abs(a - b) < 1e-12 * Math.max(a, b)) return t * Math.exp(-t / a);
    return ((a * b) / (a - b)) * (Math.exp(-t / a) - Math.exp(-t / b));
  }
  return null;
}

/** Largest value of y(t) and where it happens: fine scan then golden-section refinement. */
export function convolutionPeak(p: ConvolutionPair): { t: number; value: number } {
  const T = convolutionLength(p);
  const n = 400;
  let bestT = 0;
  let best = -Infinity;
  for (let i = 0; i <= n; i++) {
    const t = (T * i) / n;
    const v = convolveAt(p, t);
    if (v > best) {
      best = v;
      bestT = t;
    }
  }
  let lo = Math.max(0, bestT - T / n);
  let hi = Math.min(T, bestT + T / n);
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 50; i++) {
    const c = hi - g * (hi - lo);
    const d = lo + g * (hi - lo);
    if (convolveAt(p, c) > convolveAt(p, d)) hi = d;
    else lo = c;
  }
  const t = (lo + hi) / 2;
  const v = convolveAt(p, t);
  return v >= best ? { t, value: v } : { t: bestT, value: best };
}

/** Discrete convolution: y[n] = Σ x[k] h[n - k], length len(x) + len(h) - 1. */
export function convolveDiscrete(x: readonly number[], h: readonly number[]): number[] {
  if (!x.length || !h.length) return [];
  if (x.length * h.length > 1e6) throw new Error('Too many terms');
  const y = new Array<number>(x.length + h.length - 1).fill(0);
  for (let i = 0; i < x.length; i++) for (let j = 0; j < h.length; j++) y[i + j] = y[i + j]! + x[i]! * h[j]!;
  return y;
}
