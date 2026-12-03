/**
 * Analogue electronics: op-amp amplifier stages and passive RC / RLC filters.
 * Everything here is closed-form and exact in floating point; the test file
 * cross-checks the filter maths against an RK4 time-domain simulation.
 *
 * Units follow the Lab sliders: resistors in kilohms, capacitors in
 * nanofarads, inductors in millihenries, frequencies in hertz.
 */

// ---- Op amps --------------------------------------------------------------------------------

export type OpAmpConfig = 'inverting' | 'non-inverting' | 'follower' | 'summing' | 'difference';

export type OpAmpParams = {
  /** Input (or ground-leg) resistor, kilohm. */
  Rin: number;
  /** Feedback resistor, kilohm. */
  Rf: number;
  /** Amplitude of the sine input, V. */
  vin: number;
  /** Second input, a DC level in V (summing and difference only). */
  v2: number;
  /** Supply rail: the output clips at +-vsat, V. */
  vsat: number;
  /** log10 of the open-loop gain A. */
  logA: number;
};

export const OP_AMP_LABELS: Record<OpAmpConfig, string> = {
  inverting: 'Inverting',
  'non-inverting': 'Non-inverting',
  follower: 'Voltage follower',
  summing: 'Summing (inverting)',
  difference: 'Difference',
};

/** Frequency of the sine input. Gain does not depend on it: the model has unlimited bandwidth. */
export const OP_AMP_TEST_HZ = 1000;

/** Slider variables each configuration actually uses, in display order. */
export function opAmpVariables(config: OpAmpConfig): string[] {
  switch (config) {
    case 'follower':
      return ['vin', 'vsat', 'logA'];
    case 'inverting':
    case 'non-inverting':
      return ['Rin', 'Rf', 'vin', 'vsat', 'logA'];
    case 'summing':
    case 'difference':
      return ['Rin', 'Rf', 'vin', 'v2', 'vsat', 'logA'];
  }
}

/** True when the configuration has a second input. */
export function opAmpUsesV2(config: OpAmpConfig): boolean {
  return config === 'summing' || config === 'difference';
}

/** Ideal gains from the sine input (g1) and from v2 (g2): vout = g1 vin(t) + g2 v2. */
export function idealGains(config: OpAmpConfig, Rin: number, Rf: number): { g1: number; g2: number } {
  switch (config) {
    case 'inverting':
      return { g1: -Rf / Rin, g2: 0 };
    case 'non-inverting':
      return { g1: 1 + Rf / Rin, g2: 0 };
    case 'follower':
      return { g1: 1, g2: 0 };
    case 'summing':
      return { g1: -Rf / Rin, g2: -Rf / Rin };
    case 'difference':
      // v1 (the sine) drives the inverting side, v2 the non-inverting divider.
      return { g1: -Rf / Rin, g2: Rf / Rin };
  }
}

/**
 * Feedback fraction beta: the share of vout that reaches the inverting
 * input with every source set to zero. The noise gain is 1 / beta.
 */
export function feedbackFraction(config: OpAmpConfig, Rin: number, Rf: number): number {
  switch (config) {
    case 'follower':
      return 1;
    case 'summing': {
      // Both input resistors to ground in parallel form the lower leg.
      const lower = Rin / 2;
      return lower / (lower + Rf);
    }
    default:
      return Rin / (Rin + Rf);
  }
}

/**
 * Closed-loop correction for a finite open-loop gain A. With
 * vout = A (v+ - v-), any of these stages gives vout = ideal x A beta / (1 + A beta).
 */
export function loopFactor(A: number, beta: number): number {
  return (A * beta) / (1 + A * beta);
}

export const clip = (v: number, vsat: number) => Math.max(-vsat, Math.min(vsat, v));

export type OpAmpAnalysis = {
  /** Ideal gain from vin to vout. */
  idealGain: number;
  /** Gain from vin with the finite open-loop gain. */
  actualGain: number;
  /** (actual - ideal) / ideal in percent: always -100 / (1 + A beta). */
  gainErrorPct: number;
  beta: number;
  A: number;
  /** Output offset produced by v2, ideal and actual. */
  dcIdeal: number;
  dcActual: number;
  /** Largest |vout| if there were no rails. */
  peakUnclipped: number;
  /** Largest |vout| after clipping: the peak output voltage. */
  peakOut: number;
  clips: boolean;
};

export function analyzeOpAmp(config: OpAmpConfig, p: OpAmpParams): OpAmpAnalysis {
  const { g1, g2 } = idealGains(config, p.Rin, p.Rf);
  const A = Math.pow(10, p.logA);
  const beta = feedbackFraction(config, p.Rin, p.Rf);
  const k = loopFactor(A, beta);
  const dcIdeal = g2 * p.v2;
  const dcActual = k * dcIdeal;
  const peakUnclipped = Math.abs(k * g1) * Math.abs(p.vin) + Math.abs(dcActual);
  const peakOut = Math.min(p.vsat, peakUnclipped);
  return {
    idealGain: g1,
    actualGain: k * g1,
    gainErrorPct: (k - 1) * 100,
    beta,
    A,
    dcIdeal,
    dcActual,
    peakUnclipped,
    peakOut,
    clips: peakUnclipped > p.vsat,
  };
}

/** Input sine at time t (ms). */
export function opAmpInput(p: Pick<OpAmpParams, 'vin'>, tMs: number): number {
  return p.vin * Math.sin((2 * Math.PI * OP_AMP_TEST_HZ * tMs) / 1000);
}

/** Output at time t (ms), with the finite gain and the rails. */
export function opAmpOutput(config: OpAmpConfig, p: OpAmpParams, tMs: number): number {
  const { g1, g2 } = idealGains(config, p.Rin, p.Rf);
  const k = loopFactor(Math.pow(10, p.logA), feedbackFraction(config, p.Rin, p.Rf));
  return clip(k * (g1 * opAmpInput(p, tMs) + g2 * p.v2), p.vsat);
}

// ---- Filters --------------------------------------------------------------------------------

export type FilterKind = 'rc-low' | 'rc-high' | 'rlc-low' | 'rlc-high' | 'rlc-band' | 'rlc-notch';

export type FilterParams = {
  /** kilohm */
  R: number;
  /** nanofarad */
  C: number;
  /** millihenry (RLC only) */
  L: number;
};

export const FILTER_LABELS: Record<FilterKind, string> = {
  'rc-low': 'RC low-pass',
  'rc-high': 'RC high-pass',
  'rlc-low': 'RLC low-pass',
  'rlc-high': 'RLC high-pass',
  'rlc-band': 'RLC band-pass',
  'rlc-notch': 'RLC notch',
};

export const isRlc = (kind: FilterKind) => kind.startsWith('rlc');

const SI = (p: FilterParams) => ({ R: p.R * 1e3, C: p.C * 1e-9, L: p.L * 1e-3 });

export type Complex = { re: number; im: number };

const cdiv = (a: Complex, b: Complex): Complex => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};

/**
 * Transfer function H(j 2 pi f) = vout / vin. The RC kinds are a series
 * element and a shunt element; the RLC kinds are a series R, L and C with
 * the output across C (low), L (high), R (band) or L and C together (notch).
 * The RLC forms are multiplied through by j omega C, so nothing divides by
 * omega and f = 0 is safe: D = 1 - omega^2 LC + j omega RC.
 */
export function transfer(kind: FilterKind, p: FilterParams, f: number): Complex {
  const { R, C, L } = SI(p);
  const w = 2 * Math.PI * f;
  if (kind === 'rc-low' || kind === 'rc-high') {
    const x = w * R * C;
    const den = { re: 1, im: x };
    return cdiv(kind === 'rc-low' ? { re: 1, im: 0 } : { re: 0, im: x }, den);
  }
  const lc = w * w * L * C;
  const den = { re: 1 - lc, im: w * R * C };
  switch (kind) {
    case 'rlc-low':
      return cdiv({ re: 1, im: 0 }, den);
    case 'rlc-high':
      return cdiv({ re: -lc, im: 0 }, den);
    case 'rlc-band':
      return cdiv({ re: 0, im: w * R * C }, den);
    case 'rlc-notch':
      return cdiv({ re: 1 - lc, im: 0 }, den);
  }
}

/** Decibels below which a magnitude is drawn as this floor (an exact zero would be -infinity). */
export const DB_FLOOR = -240;

export type FrequencyPoint = { f: number; mag: number; db: number; phaseDeg: number };

export function response(kind: FilterKind, p: FilterParams, f: number): FrequencyPoint {
  const h = transfer(kind, p, f);
  const mag = Math.hypot(h.re, h.im);
  return { f, mag, db: mag > 0 ? Math.max(DB_FLOOR, 20 * Math.log10(mag)) : DB_FLOOR, phaseDeg: (Math.atan2(h.im, h.re) * 180) / Math.PI };
}

export type FilterAnalysis = {
  order: 1 | 2;
  /** Cutoff 1/(2 pi RC) for RC, resonance 1/(2 pi sqrt(LC)) for RLC, Hz. */
  fChar: number;
  /** Quality factor (RLC only). */
  Q: number | null;
  /** -3 dB bandwidth f0 / Q of the band-pass (and the notch's rejection band), Hz. */
  bandwidth: number | null;
  /** Half-power frequencies of the band-pass / notch, Hz. */
  halfPower: [number, number] | null;
  /** Damping ratio 1 / (2Q) (RLC only). */
  zeta: number | null;
};

export function rcCutoff(p: Pick<FilterParams, 'R' | 'C'>): number {
  return 1 / (2 * Math.PI * p.R * 1e3 * p.C * 1e-9);
}

export function rlcResonance(p: Pick<FilterParams, 'L' | 'C'>): number {
  return 1 / (2 * Math.PI * Math.sqrt(p.L * 1e-3 * p.C * 1e-9));
}

export function rlcQ(p: FilterParams): number {
  const { R, C, L } = SI(p);
  return Math.sqrt(L / C) / R;
}

/** The two -3 dB frequencies of a series-RLC band-pass: f0 (sqrt(1 + 1/(4Q^2)) -+ 1/(2Q)). */
export function halfPowerFrequencies(f0: number, Q: number): [number, number] {
  const a = Math.sqrt(1 + 1 / (4 * Q * Q));
  const b = 1 / (2 * Q);
  return [f0 * (a - b), f0 * (a + b)];
}

export function analyzeFilter(kind: FilterKind, p: FilterParams): FilterAnalysis {
  if (!isRlc(kind)) return { order: 1, fChar: rcCutoff(p), Q: null, bandwidth: null, halfPower: null, zeta: null };
  const f0 = rlcResonance(p);
  const Q = rlcQ(p);
  const banded = kind === 'rlc-band' || kind === 'rlc-notch';
  return {
    order: 2,
    fChar: f0,
    Q,
    bandwidth: banded ? f0 / Q : null,
    halfPower: banded ? halfPowerFrequencies(f0, Q) : null,
    zeta: 1 / (2 * Q),
  };
}

/** log10 f window for a Bode plot: three decades either side of the corner or resonance. */
export function bodeWindow(kind: FilterKind, p: FilterParams): { min: number; max: number } {
  const c = Math.log10(analyzeFilter(kind, p).fChar);
  return { min: c - 3, max: c + 3 };
}

export const BODE_SAMPLES = 400;

/**
 * Bode sweep sampled evenly in log10 f, plus extra points packed around a
 * resonance so a sharp peak or notch (bandwidth f0 / Q, down to 1e-3 f0)
 * is not stepped over. Returns flat [log10 f, dB, ...] and [log10 f, deg, ...].
 */
export function bodeSweep(
  kind: FilterKind,
  p: FilterParams,
  logMin: number,
  logMax: number,
  samples = BODE_SAMPLES,
): { magnitude: number[]; phase: number[] } {
  const n = Math.max(2, Math.min(2000, Math.floor(samples)));
  const xs: number[] = [];
  for (let i = 0; i <= n; i++) xs.push(logMin + ((logMax - logMin) * i) / n);
  if (isRlc(kind)) {
    const c = Math.log10(rlcResonance(p));
    xs.push(c);
    for (let e = -7; e <= -1.5; e += 0.125) {
      const d = Math.pow(10, e);
      xs.push(c - d, c + d);
    }
  }
  const sorted = xs.filter((x) => x >= logMin && x <= logMax).sort((a, b) => a - b);
  const magnitude: number[] = [];
  const phase: number[] = [];
  let prevPhase: number | null = null;
  for (const x of sorted) {
    const r = response(kind, p, Math.pow(10, x));
    magnitude.push(x, r.db);
    // A notch flips phase by 180 degrees at f0; break the line there instead of drawing a vertical stroke.
    if (prevPhase != null && Math.abs(r.phaseDeg - prevPhase) > 170) phase.push(NaN, NaN);
    phase.push(x, r.phaseDeg);
    prevPhase = r.phaseDeg;
  }
  return { magnitude, phase };
}

/** Slope of the magnitude in dB per decade between f and 10 f. */
export function slopePerDecade(kind: FilterKind, p: FilterParams, f: number): number {
  return response(kind, p, 10 * f).db - response(kind, p, f).db;
}

/**
 * Steady-state output for a unit sine input at f, sampled over `periods`
 * periods: flat [t / T, vin, ...] and [t / T, vout, ...].
 */
export function toneWaveforms(kind: FilterKind, p: FilterParams, f: number, periods = 2, samples = 240): { input: number[]; output: number[] } {
  const r = response(kind, p, f);
  const phi = (r.phaseDeg * Math.PI) / 180;
  const input: number[] = [];
  const output: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const x = (periods * i) / samples;
    input.push(x, Math.sin(2 * Math.PI * x));
    output.push(x, r.mag * Math.sin(2 * Math.PI * x + phi));
  }
  return { input, output };
}

/** Frequency label for a log axis tick: 10, 100, 1k, 15.8k, 1M. */
export function formatHz(f: number): string {
  if (!Number.isFinite(f)) return '-';
  const fmt = (v: number) => {
    const s = v.toPrecision(3);
    return s.includes('.') && !s.includes('e') ? s.replace(/\.?0+$/, '') : String(Number(s));
  };
  const a = Math.abs(f);
  if (a >= 1e9) return `${fmt(f / 1e9)}G`;
  if (a >= 1e6) return `${fmt(f / 1e6)}M`;
  if (a >= 1e3) return `${fmt(f / 1e3)}k`;
  return fmt(f);
}
