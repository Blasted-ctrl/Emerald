/**
 * 2x2 real matrices, row-major [a, b, c, d] for
 *   | a  b |
 *   | c  d |
 */
export type Mat2 = readonly [number, number, number, number];
export type Vec2 = readonly [number, number];

export const det2 = ([a, b, c, d]: Mat2): number => a * d - b * c;
export const trace2 = ([a, , , d]: Mat2): number => a + d;

export function apply2([a, b, c, d]: Mat2, [x, y]: Vec2): [number, number] {
  return [a * x + b * y, c * x + d * y];
}

export function multiply2(m: Mat2, n: Mat2): [number, number, number, number] {
  return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3]];
}

export type Complex = { re: number; im: number };

export type Eigen2 =
  | {
      kind: 'real';
      /** Sorted ascending. */
      values: [number, number];
      /** Unit eigenvectors matching `values`. */
      vectors: [Vec2, Vec2];
    }
  | {
      kind: 'repeated';
      value: number;
      /** One vector for a defective matrix, two for a multiple of the identity. */
      vectors: Vec2[];
    }
  | {
      kind: 'complex';
      /** value = re +- i im with im > 0. */
      value: Complex;
      /** Eigenvector for re + i im as real and imaginary parts. */
      vector: { re: Vec2; im: Vec2 };
    };

const EPS = 1e-10;

function unit([x, y]: Vec2): Vec2 {
  const n = Math.hypot(x, y);
  return n === 0 ? [0, 0] : [x / n, y / n];
}

function scale(m: Mat2): number {
  return Math.max(1, Math.abs(m[0]), Math.abs(m[1]), Math.abs(m[2]), Math.abs(m[3]));
}

/** Eigenvector for a real eigenvalue: a non-zero row of (A - lambda I) is orthogonal to it. */
function realEigenvector(m: Mat2, lambda: number): Vec2 {
  const [a, b, c, d] = m;
  const r1: Vec2 = [a - lambda, b];
  const r2: Vec2 = [c, d - lambda];
  const row = Math.hypot(...r1) >= Math.hypot(...r2) ? r1 : r2;
  if (Math.hypot(...row) < EPS * scale(m)) return [1, 0];
  return unit([-row[1], row[0]]);
}

export function eigen2(m: Mat2): Eigen2 {
  const tr = trace2(m);
  const dt = det2(m);
  const disc = tr * tr - 4 * dt;
  const tol = EPS * scale(m) * scale(m);
  if (disc > tol) {
    const s = Math.sqrt(disc);
    const l1 = (tr - s) / 2;
    const l2 = (tr + s) / 2;
    return { kind: 'real', values: [l1, l2], vectors: [realEigenvector(m, l1), realEigenvector(m, l2)] };
  }
  if (disc >= -tol) {
    const l = tr / 2;
    const [a, b, c, d] = m;
    const k = EPS * scale(m);
    const isScalar = Math.abs(b) < k && Math.abs(c) < k && Math.abs(a - d) < k;
    return { kind: 'repeated', value: l, vectors: isScalar ? [[1, 0], [0, 1]] : [realEigenvector(m, l)] };
  }
  const re = tr / 2;
  const im = Math.sqrt(-disc) / 2;
  const [a, b, c] = m;
  // (A - lambda I) v = 0 with v = (b, lambda - a) when b != 0, else (lambda - d, c).
  let vre: Vec2;
  let vim: Vec2;
  if (Math.abs(b) > EPS) {
    vre = [b, re - a];
    vim = [0, im];
  } else {
    vre = [re - m[3], c];
    vim = [im, 0];
  }
  const n = Math.hypot(vre[0], vre[1], vim[0], vim[1]);
  return {
    kind: 'complex',
    value: { re, im },
    vector: { re: [vre[0] / n, vre[1] / n], im: [vim[0] / n, vim[1] / n] },
  };
}

/** Eigenvalues as complex numbers, in a stable order (for display and tests). */
export function eigenvalues2(m: Mat2): [Complex, Complex] {
  const e = eigen2(m);
  if (e.kind === 'real') return [{ re: e.values[0], im: 0 }, { re: e.values[1], im: 0 }];
  if (e.kind === 'repeated') return [{ re: e.value, im: 0 }, { re: e.value, im: 0 }];
  return [{ re: e.value.re, im: e.value.im }, { re: e.value.re, im: -e.value.im }];
}

// ---- Linear systems x' = A x -------------------------------------------------------

export type FixedPointType = 'saddle' | 'node' | 'degenerate-node' | 'star' | 'spiral' | 'center' | 'non-isolated';
export type Stability = 'stable' | 'unstable' | 'neutral';

export type PhaseClassification = {
  type: FixedPointType;
  stability: Stability;
  trace: number;
  det: number;
  discriminant: number;
};

export const FIXED_POINT_LABELS: Record<FixedPointType, string> = {
  saddle: 'Saddle',
  node: 'Node',
  'degenerate-node': 'Degenerate node',
  star: 'Star',
  spiral: 'Spiral',
  center: 'Centre',
  'non-isolated': 'Line of fixed points',
};

/**
 * Classifies the origin of x' = A x from the trace-determinant plane.
 * Boundary cases (det = 0, trace = 0, discriminant = 0) use a tolerance; in
 * a real nonlinear system those borderline cases are exactly the ones a
 * linearisation cannot decide.
 */
export function classifyLinearSystem(m: Mat2): PhaseClassification {
  const tr = trace2(m);
  const dt = det2(m);
  const disc = tr * tr - 4 * dt;
  const k = EPS * scale(m) * scale(m);
  const base = { trace: tr, det: dt, discriminant: disc };
  const signStability = (): Stability => (tr < -k ? 'stable' : tr > k ? 'unstable' : 'neutral');
  if (dt < -k) return { ...base, type: 'saddle', stability: 'unstable' };
  if (Math.abs(dt) <= k) return { ...base, type: 'non-isolated', stability: tr > k ? 'unstable' : tr < -k ? 'stable' : 'neutral' };
  if (Math.abs(tr) <= k) return { ...base, type: 'center', stability: 'neutral' };
  if (disc < -k) return { ...base, type: 'spiral', stability: signStability() };
  if (disc <= k) {
    const e = eigen2(m);
    const star = e.kind === 'repeated' && e.vectors.length === 2;
    return { ...base, type: star ? 'star' : 'degenerate-node', stability: signStability() };
  }
  return { ...base, type: 'node', stability: signStability() };
}
