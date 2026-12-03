/**
 * Taylor polynomials of five functions about a centre a, from their exact
 * derivatives, with the Lagrange remainder bound
 *   |f(x) - P_n(x)| <= M |x - a|^(n+1) / (n+1)!,
 * where M is the largest |f^(n+1)| between a and x. Each M here is found
 * exactly: sin and cos derivatives are |sin| or |cos| (max 1 when a peak is
 * inside the interval, otherwise at an end); e^x, 1/(1+x)^k and 1/(1-x)^k
 * are monotonic, so the maximum is at one end.
 */

export type TaylorFunction = 'sin' | 'cos' | 'exp' | 'ln1p' | 'geometric';

export const MAX_TAYLOR_DEGREE = 60;

export const TAYLOR_LABELS: Record<TaylorFunction, string> = {
  sin: 'sin x',
  cos: 'cos x',
  exp: 'e^x',
  ln1p: 'ln(1 + x)',
  geometric: '1 / (1 - x)',
};

/** f(x); NaN outside the domain (x <= -1 for ln(1 + x), x = 1 for 1/(1 - x)). */
export function taylorFunction(fn: TaylorFunction, x: number): number {
  switch (fn) {
    case 'sin':
      return Math.sin(x);
    case 'cos':
      return Math.cos(x);
    case 'exp':
      return Math.exp(x);
    case 'ln1p':
      return x > -1 ? Math.log1p(x) : NaN;
    case 'geometric':
      return x === 1 ? NaN : 1 / (1 - x);
  }
}

/** The k-th derivative at x. */
export function derivativeAt(fn: TaylorFunction, k: number, x: number): number {
  switch (fn) {
    case 'sin':
      return Math.sin(x + (k * Math.PI) / 2);
    case 'cos':
      return Math.cos(x + (k * Math.PI) / 2);
    case 'exp':
      return Math.exp(x);
    case 'ln1p': {
      if (!(x > -1)) return NaN;
      if (k === 0) return Math.log1p(x);
      let fact = 1;
      for (let i = 2; i < k; i++) fact *= i; // (k - 1)!
      return ((k % 2 === 1 ? 1 : -1) * fact) / Math.pow(1 + x, k);
    }
    case 'geometric': {
      if (x === 1) return NaN;
      let fact = 1;
      for (let i = 2; i <= k; i++) fact *= i; // k!
      return fact / Math.pow(1 - x, k + 1);
    }
  }
}

/** Coefficients c_0..c_n of P_n(x) = Σ c_k (x - a)^k. */
export function taylorCoefficients(fn: TaylorFunction, a: number, n: number): number[] {
  const deg = Math.max(0, Math.min(MAX_TAYLOR_DEGREE, Math.floor(n)));
  const out: number[] = [];
  let fact = 1;
  for (let k = 0; k <= deg; k++) {
    if (k > 0) fact *= k;
    switch (fn) {
      case 'ln1p':
        // f^(k)(a) / k! = (-1)^(k-1) / (k (1 + a)^k), computed without factorials.
        out.push(k === 0 ? Math.log1p(a) : (k % 2 === 1 ? 1 : -1) / (k * Math.pow(1 + a, k)));
        break;
      case 'geometric':
        out.push(1 / Math.pow(1 - a, k + 1));
        break;
      default:
        out.push(derivativeAt(fn, k, a) / fact);
    }
  }
  return out;
}

/** Evaluates Σ c_k (x - a)^k by Horner's rule. */
export function evaluatePolynomial(coefficients: readonly number[], a: number, x: number): number {
  const u = x - a;
  let s = 0;
  for (let k = coefficients.length - 1; k >= 0; k--) s = s * u + coefficients[k]!;
  return s;
}

export function taylorPolynomial(fn: TaylorFunction, a: number, n: number, x: number): number {
  return evaluatePolynomial(taylorCoefficients(fn, a, n), a, x);
}

/** Largest |f^(k)| on the closed interval between a and x. */
export function derivativeMax(fn: TaylorFunction, k: number, a: number, x: number): number {
  const lo = Math.min(a, x);
  const hi = Math.max(a, x);
  switch (fn) {
    case 'sin':
    case 'cos': {
      // |sin(ξ + φ)| with φ = kπ/2 (plus π/2 for cos) peaks at ξ + φ = π/2 + mπ.
      const phase = (k * Math.PI) / 2 + (fn === 'cos' ? Math.PI / 2 : 0);
      const m = Math.ceil((lo + phase - Math.PI / 2) / Math.PI);
      if (Math.PI / 2 + m * Math.PI - phase <= hi) return 1;
      return Math.max(Math.abs(Math.sin(lo + phase)), Math.abs(Math.sin(hi + phase)));
    }
    case 'exp':
      return Math.exp(hi);
    case 'ln1p':
      // (k-1)! / (1 + ξ)^k is largest where ξ is smallest.
      return Math.abs(derivativeAt(fn, k, lo));
    case 'geometric':
      // k! / (1 - ξ)^(k+1) is largest where ξ is largest (ξ < 1).
      return Math.abs(derivativeAt(fn, k, hi));
  }
}

/** Lagrange bound M |x - a|^(n+1) / (n+1)!, arranged to avoid overflowing factorials. */
export function lagrangeBound(fn: TaylorFunction, a: number, n: number, x: number): number {
  const deg = Math.max(0, Math.min(MAX_TAYLOR_DEGREE, Math.floor(n)));
  const d = Math.abs(x - a);
  const k = deg + 1;
  if (d === 0) return 0;
  switch (fn) {
    case 'ln1p': {
      const lo = Math.min(a, x);
      if (!(lo > -1)) return Infinity;
      // (k-1)!/(1+lo)^k · d^k / k! = (d / (1 + lo))^k / k
      return Math.pow(d / (1 + lo), k) / k;
    }
    case 'geometric': {
      const hi = Math.max(a, x);
      if (!(hi < 1)) return Infinity;
      // k!/(1-hi)^(k+1) · d^k / k! = (d / (1 - hi))^k / (1 - hi)
      return Math.pow(d / (1 - hi), k) / (1 - hi);
    }
    default: {
      let term = derivativeMax(fn, k, a, x);
      for (let i = 1; i <= k; i++) term *= d / i;
      return term;
    }
  }
}

/** Radius of convergence of the series about a. */
export function radiusOfConvergence(fn: TaylorFunction, a: number): number {
  if (fn === 'ln1p') return 1 + a;
  if (fn === 'geometric') return 1 - a;
  return Infinity;
}

export type TaylorReport = {
  fx: number;
  px: number;
  error: number;
  bound: number;
  radius: number;
  /** |x0 - a| below the radius of convergence. */
  inside: boolean;
};

export function taylorReport(fn: TaylorFunction, a: number, n: number, x0: number): TaylorReport {
  const fx = taylorFunction(fn, x0);
  const px = taylorPolynomial(fn, a, n, x0);
  const radius = radiusOfConvergence(fn, a);
  return { fx, px, error: Math.abs(fx - px), bound: lagrangeBound(fn, a, n, x0), radius, inside: Math.abs(x0 - a) < radius };
}
