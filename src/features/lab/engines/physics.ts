import { solveOde } from './ode';

/**
 * Lumped, linear, ideal models. Springs obey Hooke's law, dampers are
 * viscous (force proportional to velocity), resistors, inductors and
 * capacitors are ideal and the source is an ideal step. Real parts saturate,
 * heat up, have parasitics and tolerances; none of that is modelled.
 */

export type DampingType = 'undamped' | 'underdamped' | 'critical' | 'overdamped';

/** Relative tolerance for calling a system critically damped. */
export const CRITICAL_TOLERANCE = 1e-6;

export function classifyDamping(zeta: number): DampingType {
  if (zeta === 0) return 'undamped';
  if (Math.abs(zeta - 1) <= CRITICAL_TOLERANCE) return 'critical';
  return zeta < 1 ? 'underdamped' : 'overdamped';
}

export const DAMPING_LABELS: Record<DampingType, string> = {
  undamped: 'Undamped',
  underdamped: 'Underdamped',
  critical: 'Critically damped',
  overdamped: 'Overdamped',
};

/**
 * Free response of u'' + 2 zeta wn u' + wn^2 u = 0 with u(0) = u0, u'(0) = v0.
 * Shared by the mass-spring-damper and the series RLC circuit.
 */
export function dampedFreeResponse(wn: number, zeta: number, u0: number, v0: number, t: number): number {
  const type = classifyDamping(zeta);
  if (type === 'critical') {
    return (u0 + (v0 + wn * u0) * t) * Math.exp(-wn * t);
  }
  if (type === 'overdamped') {
    const s = Math.sqrt(zeta * zeta - 1);
    const r1 = -wn * (zeta - s);
    const r2 = -wn * (zeta + s);
    const A = (v0 - r2 * u0) / (r1 - r2);
    const B = u0 - A;
    return A * Math.exp(r1 * t) + B * Math.exp(r2 * t);
  }
  const wd = wn * Math.sqrt(1 - zeta * zeta);
  return Math.exp(-zeta * wn * t) * (u0 * Math.cos(wd * t) + ((v0 + zeta * wn * u0) / wd) * Math.sin(wd * t));
}

// ---- Mass-spring-damper ---------------------------------------------------------

export type MsdParams = { m: number; c: number; k: number; x0: number; v0: number };

export type MsdAnalysis = {
  /** Natural angular frequency sqrt(k/m), rad/s. */
  wn: number;
  /** Damping ratio c / (2 sqrt(k m)). */
  zeta: number;
  type: DampingType;
  /** Damped angular frequency for oscillating systems, otherwise null. */
  wd: number | null;
  /** Critical damping coefficient 2 sqrt(k m). */
  cCritical: number;
};

export function analyzeMsd({ m, c, k }: Pick<MsdParams, 'm' | 'c' | 'k'>): MsdAnalysis {
  const wn = Math.sqrt(k / m);
  const cCritical = 2 * Math.sqrt(k * m);
  const zeta = c / cCritical;
  const type = classifyDamping(zeta);
  const wd = zeta < 1 && type !== 'critical' ? wn * Math.sqrt(1 - zeta * zeta) : null;
  return { wn, zeta, type, wd, cCritical };
}

export function msdExact(p: MsdParams, t: number): number {
  const { wn, zeta } = analyzeMsd(p);
  return dampedFreeResponse(wn, zeta, p.x0, p.v0, t);
}

export type TimeSeries = { t: number[]; x: number[]; v: number[] };

/** RK4 simulation of m x'' + c x' + k x = 0. */
export function simulateMsd(p: MsdParams, tEnd: number, h: number): TimeSeries {
  const sol = solveOde((_, s) => [s[1]!, (-p.c * s[1]! - p.k * s[0]!) / p.m], [p.x0, p.v0], 0, tEnd, h);
  return { t: sol.t, x: sol.y.map((s) => s[0]!), v: sol.y.map((s) => s[1]!) };
}

/** Kinetic plus spring energy, joules. */
export function msdEnergy(p: Pick<MsdParams, 'm' | 'k'>, x: number, v: number): number {
  return 0.5 * p.m * v * v + 0.5 * p.k * x * x;
}

// ---- Circuits ----------------------------------------------------------------------

export type CircuitKind = 'rc' | 'rl' | 'rlc';

export type CircuitParams = { R: number; L: number; C: number; V: number };

export type CircuitAnalysis = {
  kind: CircuitKind;
  /** Time constant for RC and RL; null for RLC. */
  tau: number | null;
  /** RLC only: undamped natural frequency 1/sqrt(LC) and damping ratio. */
  w0: number | null;
  zeta: number | null;
  type: DampingType | null;
};

export function analyzeCircuit(kind: CircuitKind, p: CircuitParams): CircuitAnalysis {
  if (kind === 'rc') return { kind, tau: p.R * p.C, w0: null, zeta: null, type: null };
  if (kind === 'rl') return { kind, tau: p.L / p.R, w0: null, zeta: null, type: null };
  const w0 = 1 / Math.sqrt(p.L * p.C);
  const zeta = (p.R / 2) * Math.sqrt(p.C / p.L);
  return { kind, tau: null, w0, zeta, type: classifyDamping(zeta) };
}

/**
 * Step response with everything at rest before t = 0.
 * RC: capacitor voltage. RL: inductor current. RLC: capacitor voltage.
 */
export function circuitExact(kind: CircuitKind, p: CircuitParams, t: number): number {
  if (t < 0) return 0;
  if (kind === 'rc') return p.V * (1 - Math.exp(-t / (p.R * p.C)));
  if (kind === 'rl') return (p.V / p.R) * (1 - Math.exp((-t * p.R) / p.L));
  const a = analyzeCircuit('rlc', p);
  // u = vC - V obeys the damped free equation with u(0) = -V, u'(0) = 0.
  return p.V + dampedFreeResponse(a.w0!, a.zeta!, -p.V, 0, t);
}

/** Final value of the plotted quantity (volts for RC and RLC, amps for RL). */
export function circuitFinalValue(kind: CircuitKind, p: CircuitParams): number {
  return kind === 'rl' ? p.V / p.R : p.V;
}

/** RK4 simulation of the same quantity as `circuitExact`. */
export function simulateCircuit(kind: CircuitKind, p: CircuitParams, tEnd: number, h: number): { t: number[]; y: number[] } {
  if (kind === 'rc') {
    const sol = solveOde((_, s) => [(p.V - s[0]!) / (p.R * p.C)], [0], 0, tEnd, h);
    return { t: sol.t, y: sol.y.map((s) => s[0]!) };
  }
  if (kind === 'rl') {
    const sol = solveOde((_, s) => [(p.V - p.R * s[0]!) / p.L], [0], 0, tEnd, h);
    return { t: sol.t, y: sol.y.map((s) => s[0]!) };
  }
  // State [vC, i]: C vC' = i, L i' = V - R i - vC.
  const sol = solveOde((_, s) => [s[1]! / p.C, (p.V - p.R * s[1]! - s[0]!) / p.L], [0, 0], 0, tEnd, h);
  return { t: sol.t, y: sol.y.map((s) => s[0]!) };
}

/** Peak overshoot of an RLC step response as a fraction of V (0 if none). */
export function rlcOvershoot(p: CircuitParams): number {
  const a = analyzeCircuit('rlc', p);
  if (a.type !== 'underdamped' && a.type !== 'undamped') return 0;
  const z = a.zeta!;
  return Math.exp((-Math.PI * z) / Math.sqrt(1 - z * z));
}

/**
 * Time window that shows the interesting part of a step response: six time
 * constants for RC and RL, the decay envelope (at most 30 periods) for RLC.
 */
export function circuitWindow(kind: CircuitKind, p: CircuitParams): number {
  const a = analyzeCircuit(kind, p);
  if (a.tau != null) return 6 * a.tau;
  const w0 = a.w0!;
  const z = a.zeta!;
  const period = (2 * Math.PI) / w0;
  if (z < 1) return Math.min(30 * period, Math.max(2 * period, 5 / Math.max(z * w0, 1e-9)));
  // Slowest pole -w0 (z - sqrt(z^2 - 1)) sets the settling time.
  const slow = w0 * (z - Math.sqrt(Math.max(0, z * z - 1)));
  return Math.max(2 * period, 6 / slow);
}
