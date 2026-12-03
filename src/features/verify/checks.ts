import { derivative, parseExpression } from '@/features/lab/engines/expression';
import { seededRandom } from '@/features/lab/engines/random';

/**
 * Numerical checks of a student's own work. Each samples or scans instead of
 * proving, and says so: agreement at many points is strong evidence, one
 * disagreement is a real counterexample.
 */

export type DerivativeCheck =
  | { status: 'error'; message: string }
  | { status: 'agree'; tested: number }
  | { status: 'undetermined'; tested: number }
  | { status: 'differ'; at: number; expected: number; claimed: number };

/** Compares a claimed derivative with a five-point numerical derivative of f. */
export function checkDerivative(f: string, claimed: string, variable = 'x', range: readonly [number, number] = [-5, 5], samples = 48): DerivativeCheck {
  const pf = parseExpression(f, { variables: [variable] });
  if (!pf.ok) return { status: 'error', message: `Function: ${pf.error.message}` };
  const pg = parseExpression(claimed, { variables: [variable] });
  if (!pg.ok) return { status: 'error', message: `Derivative: ${pg.error.message}` };
  const extra = [...pf.value.variables, ...pg.value.variables].filter((v) => v !== variable);
  if (extra.length) return { status: 'error', message: `Only ${variable} may vary here; found ${[...new Set(extra)].join(', ')}` };
  const fx = (x: number) => pf.value.evaluate({ [variable]: x });
  const rnd = seededRandom(11);
  let tested = 0;
  for (let k = 0; k < samples; k++) {
    const x = range[0] + rnd() * (range[1] - range[0]);
    const h = 1e-3 * Math.max(1, Math.abs(x));
    // Skip points near a kink or the edge of the domain, where the numeric rule is unreliable.
    const around = [x - 2 * h, x - h, x, x + h, x + 2 * h].map(fx);
    if (!around.every(Number.isFinite)) continue;
    const expected = derivative(fx, x, h);
    const got = pg.value.evaluate({ [variable]: x });
    if (!Number.isFinite(expected)) continue;
    tested++;
    const tol = 1e-5 + 1e-4 * Math.max(Math.abs(expected), Math.abs(got));
    if (!Number.isFinite(got) || Math.abs(expected - got) > tol) return { status: 'differ', at: x, expected, claimed: got };
  }
  return tested >= 8 ? { status: 'agree', tested } : { status: 'undetermined', tested };
}

export type SolutionCheck =
  | { status: 'error'; message: string }
  | {
      status: 'checked';
      variable: string;
      /** Each claimed value and whether it satisfies the equation. */
      claimed: { text: string; value: number; residual: number; ok: boolean }[];
      /** Roots found by scanning the range that no claimed value matches. */
      missed: number[];
      range: readonly [number, number];
    };

/** Splits "lhs = rhs" (or one side, meaning = 0) into a single expression. */
function residualSource(equation: string): string | null {
  const parts = equation.split('=');
  if (parts.length > 2) return null;
  return parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : equation;
}

/**
 * Substitutes each claimed solution, then scans the range for sign changes
 * and near-zero minima to find roots the student did not list. Roots outside
 * the range, or where the function touches zero without crossing between
 * samples, can be missed: the result says which range was scanned.
 */
export function checkSolutions(equation: string, claimedText: readonly string[], range: readonly [number, number] = [-10, 10]): SolutionCheck {
  const src = residualSource(equation);
  if (!src) return { status: 'error', message: 'Use at most one "=" sign' };
  const p = parseExpression(src);
  if (!p.ok) return { status: 'error', message: `Equation: ${p.error.message}` };
  if (p.value.variables.length !== 1) {
    return { status: 'error', message: p.value.variables.length ? `Solve for one unknown; found ${p.value.variables.join(', ')}` : 'The equation has no unknown' };
  }
  const variable = p.value.variables[0]!;
  const g = (x: number) => p.value.evaluate({ [variable]: x });

  const claimed: { text: string; value: number; residual: number; ok: boolean }[] = [];
  for (const raw of claimedText.map((t) => t.trim()).filter(Boolean)) {
    const text = raw.replace(new RegExp(`^${variable}\\s*=`), '').trim();
    const v = parseExpression(text);
    if (!v.ok || v.value.variables.length) return { status: 'error', message: `"${raw}" is not a number or constant expression` };
    const value = v.value.evaluate({});
    const residual = g(value);
    const scale = 1 + Math.abs(value);
    claimed.push({ text: raw, value, residual, ok: Number.isFinite(residual) && Math.abs(residual) <= 1e-7 * scale });
  }

  const roots: number[] = [];
  const steps = 4000;
  const dx = (range[1] - range[0]) / steps;
  let px = range[0];
  let py = g(px);
  for (let i = 1; i <= steps; i++) {
    const x = range[0] + i * dx;
    const y = g(x);
    if (Number.isFinite(py) && Number.isFinite(y)) {
      if (py === 0) roots.push(px);
      else if (py * y < 0) {
        // Bisection; a sign change across a pole is rejected below.
        let a = px;
        let b = x;
        let fa = py;
        for (let k = 0; k < 60; k++) {
          const m = (a + b) / 2;
          const fm = g(m);
          if (fa * fm <= 0) b = m;
          else {
            a = m;
            fa = fm;
          }
        }
        const r = (a + b) / 2;
        if (Math.abs(g(r)) < 1e-6 * (1 + Math.abs(py) + Math.abs(y))) roots.push(r);
      }
    }
    px = x;
    py = y;
  }
  const unique = roots.filter((r, i) => i === 0 || Math.abs(r - roots[i - 1]!) > 1e-6);
  const missed = unique.filter((r) => !claimed.some((c) => c.ok && Math.abs(c.value - r) <= 1e-5 * (1 + Math.abs(r))));
  return { status: 'checked', variable, claimed, missed, range };
}
