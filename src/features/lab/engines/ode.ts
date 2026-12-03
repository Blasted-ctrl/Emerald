/**
 * Classical fourth-order Runge-Kutta with a fixed step. Local error is
 * O(h^5) and global error O(h^4) for smooth right-hand sides; there is no
 * step-size control, so stiff systems need a small h. That is a teaching
 * solver, not a replacement for an adaptive library integrator.
 */

export type OdeSystem = (t: number, y: readonly number[]) => number[];

export function rk4Step(f: OdeSystem, t: number, y: readonly number[], h: number): number[] {
  const n = y.length;
  const k1 = f(t, y);
  const y2 = new Array<number>(n);
  for (let i = 0; i < n; i++) y2[i] = y[i]! + (h / 2) * k1[i]!;
  const k2 = f(t + h / 2, y2);
  const y3 = new Array<number>(n);
  for (let i = 0; i < n; i++) y3[i] = y[i]! + (h / 2) * k2[i]!;
  const k3 = f(t + h / 2, y3);
  const y4 = new Array<number>(n);
  for (let i = 0; i < n; i++) y4[i] = y[i]! + h * k3[i]!;
  const k4 = f(t + h, y4);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = y[i]! + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!);
  return out;
}

export type OdeSolution = {
  t: number[];
  /** y[k] is the state at t[k]. */
  y: number[][];
  /** True when the run stopped early: the state blew up or left the bounds. */
  stopped: boolean;
};

/** Hard cap so a slider can never ask for an unbounded amount of work. */
export const MAX_ODE_STEPS = 20_000;

/**
 * Integrates from t0 to t1 (t1 may be below t0 to run backwards). Stops at a
 * non-finite state, or when `bound` is given and any component exceeds it.
 */
export function solveOde(
  f: OdeSystem,
  y0: readonly number[],
  t0: number,
  t1: number,
  h: number,
  options: { bound?: number; maxSteps?: number } = {},
): OdeSolution {
  const span = t1 - t0;
  const maxSteps = Math.min(options.maxSteps ?? MAX_ODE_STEPS, MAX_ODE_STEPS);
  const steps = Math.min(maxSteps, Math.max(1, Math.ceil(Math.abs(span) / Math.abs(h))));
  const dt = span / steps;
  const ts = [t0];
  const ys = [y0.slice()];
  let y = y0.slice();
  let stopped = false;
  for (let k = 0; k < steps; k++) {
    const t = t0 + k * dt;
    const next = rk4Step(f, t, y, dt);
    if (next.some((v) => !Number.isFinite(v) || (options.bound != null && Math.abs(v) > options.bound))) {
      stopped = true;
      break;
    }
    y = next;
    ts.push(t0 + (k + 1) * dt);
    ys.push(y);
  }
  return { t: ts, y: ys, stopped };
}

/** Trajectory of a 2D autonomous field from (x0, y0), as flat [x, y, ...]. */
export function trajectory2d(
  field: (x: number, y: number) => [number, number],
  x0: number,
  y0: number,
  tEnd: number,
  h: number,
  bound: number,
): number[] {
  const sol = solveOde((_, s) => field(s[0]!, s[1]!), [x0, y0], 0, tEnd, h, { bound });
  const out: number[] = [];
  for (const s of sol.y) out.push(s[0]!, s[1]!);
  return out;
}
