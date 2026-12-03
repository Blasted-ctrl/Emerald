/**
 * Fourier series of three periodic waves and Fourier transforms of four
 * pulses, with closed forms and numerical checks. Everything is pure and
 * deterministic, and every loop is bounded.
 *
 * Series: period 1 s, amplitude A, all three waves are odd, so only sine
 * terms appear: x(t) = sum over n of b_n sin(2π n t).
 *   square    A on (0, 1/2), -A on (1/2, 1)          b_n = 4A/(nπ), odd n
 *   sawtooth  2A t on (-1/2, 1/2), repeated           b_n = 2A(-1)^(n+1)/(nπ)
 *   triangle  4A t on [-1/4, 1/4], 2A - 4A t after    b_n = 8A(-1)^((n-1)/2)/(nπ)², odd n
 *
 * Transform: X(f) = ∫ x(t) e^(-i 2π f t) dt.
 */

export type Wave = 'square' | 'sawtooth' | 'triangle';
export type Pulse = 'rect' | 'gaussian' | 'exponential' | 'tone-burst';
export type Complex = { re: number; im: number };

/** Most harmonics any series computation will use. */
export const MAX_HARMONICS = 1000;

const TAU = 2 * Math.PI;

const frac = (t: number) => t - Math.floor(t);

/** The wave itself; at a jump it returns the midpoint, as the series does. */
export function waveValue(wave: Wave, A: number, t: number): number {
  const p = frac(t);
  switch (wave) {
    case 'square':
      if (p === 0 || p === 0.5) return 0;
      return p < 0.5 ? A : -A;
    case 'sawtooth': {
      if (p === 0.5) return 0;
      const u = p < 0.5 ? p : p - 1;
      return 2 * A * u;
    }
    case 'triangle': {
      const u = p < 0.75 ? p : p - 1; // in [-1/4, 3/4)
      return u <= 0.25 ? 4 * A * u : 2 * A - 4 * A * u;
    }
  }
}

/** Sine coefficient b_n (n >= 1) in closed form; the cosine coefficients are all zero. */
export function sineCoefficient(wave: Wave, A: number, n: number): number {
  if (!Number.isInteger(n) || n < 1) return 0;
  switch (wave) {
    case 'square':
      return n % 2 === 1 ? (4 * A) / (n * Math.PI) : 0;
    case 'sawtooth':
      return ((n % 2 === 1 ? 2 : -2) * A) / (n * Math.PI);
    case 'triangle':
      return n % 2 === 1 ? ((((n - 1) / 2) % 2 === 0 ? 8 : -8) * A) / (n * n * Math.PI * Math.PI) : 0;
  }
}

/** b_1 .. b_N; index 0 holds b_1. */
export function sineCoefficients(wave: Wave, A: number, N: number): number[] {
  const n = Math.max(0, Math.min(MAX_HARMONICS, Math.floor(N)));
  return Array.from({ length: n }, (_, i) => sineCoefficient(wave, A, i + 1));
}

/** Which harmonics appear and how their amplitudes fall off. */
export type HarmonicPattern = 'odd-1/n' | 'odd-1/n2' | 'all-1/n' | 'all-1/n2';

export function harmonicPattern(wave: Wave): HarmonicPattern {
  return wave === 'square' ? 'odd-1/n' : wave === 'sawtooth' ? 'all-1/n' : 'odd-1/n2';
}

export const HARMONIC_PATTERN_LABELS: Record<HarmonicPattern, string> = {
  'odd-1/n': 'Odd harmonics only, falling as 1/n',
  'odd-1/n2': 'Odd harmonics only, falling as 1/n²',
  'all-1/n': 'All harmonics, falling as 1/n',
  'all-1/n2': 'All harmonics, falling as 1/n²',
};

/** Partial sum with harmonics 1..N at time t. */
export function partialSum(wave: Wave, A: number, N: number, t: number): number {
  const n = Math.max(0, Math.min(MAX_HARMONICS, Math.floor(N)));
  let s = 0;
  for (let k = 1; k <= n; k++) {
    const b = sineCoefficient(wave, A, k);
    if (b !== 0) s += b * Math.sin(TAU * k * t);
  }
  return s;
}

/** Smooth pieces of one period, so quadrature never straddles a jump or corner. */
function pieces(wave: Wave, A: number): { t0: number; t1: number; f: (t: number) => number }[] {
  switch (wave) {
    case 'square':
      return [
        { t0: 0, t1: 0.5, f: () => A },
        { t0: 0.5, t1: 1, f: () => -A },
      ];
    case 'sawtooth':
      return [
        { t0: 0, t1: 0.5, f: (t) => 2 * A * t },
        { t0: 0.5, t1: 1, f: (t) => 2 * A * (t - 1) },
      ];
    case 'triangle':
      return [
        { t0: 0, t1: 0.25, f: (t) => 4 * A * t },
        { t0: 0.25, t1: 0.75, f: (t) => 2 * A - 4 * A * t },
        { t0: 0.75, t1: 1, f: (t) => 4 * A * (t - 1) },
      ];
  }
}

/** Composite Simpson's rule with `intervals` (made even) subintervals. */
export function simpsonRule(f: (t: number) => number, a: number, b: number, intervals: number): number {
  const n = Math.max(2, Math.ceil(intervals / 2) * 2);
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(a + i * h);
  return (s * h) / 3;
}

/**
 * a_n and b_n by Simpson's rule over each smooth piece of one period
 * (`intervals` per piece): a check on the closed forms.
 */
export function numericCoefficients(wave: Wave, A: number, n: number, intervals = 1024): { a: number; b: number } {
  let a = 0;
  let b = 0;
  for (const p of pieces(wave, A)) {
    a += simpsonRule((t) => p.f(t) * Math.cos(TAU * n * t), p.t0, p.t1, intervals);
    b += simpsonRule((t) => p.f(t) * Math.sin(TAU * n * t), p.t0, p.t1, intervals);
  }
  return { a: 2 * a, b: 2 * b };
}

/** Mean power over a period, ∫ x² dt: A² for the square wave, A²/3 for the others. */
export function wavePower(wave: Wave, A: number): number {
  return wave === 'square' ? A * A : (A * A) / 3;
}

/** Power in harmonics 1..N (Parseval): the sum of b_n² / 2. */
export function capturedPower(wave: Wave, A: number, N: number): number {
  return sineCoefficients(wave, A, N).reduce((s, b) => s + (b * b) / 2, 0);
}

/** Size of the jump in the wave (0 for the continuous triangle). */
export function waveJump(wave: Wave, A: number): number {
  return wave === 'triangle' ? 0 : 2 * A;
}

/**
 * Largest value of the partial sum over a period, found by a fine scan and a
 * golden-section refinement around the best sample.
 */
export function partialSumMax(wave: Wave, A: number, N: number): { t: number; value: number } {
  const n = Math.max(1, Math.min(MAX_HARMONICS, Math.floor(N)));
  const samples = Math.min(20000, Math.max(2000, n * 40));
  const f = (t: number) => partialSum(wave, A, n, t);
  let bestT = 0;
  let best = -Infinity;
  for (let i = 0; i < samples; i++) {
    const t = i / samples;
    const v = f(t);
    if (v > best) {
      best = v;
      bestT = t;
    }
  }
  // Golden-section search on the bracket around the best sample.
  let lo = bestT - 1 / samples;
  let hi = bestT + 1 / samples;
  const g = (Math.sqrt(5) - 1) / 2;
  let c = hi - g * (hi - lo);
  let d = lo + g * (hi - lo);
  let fc = f(c);
  let fd = f(d);
  for (let i = 0; i < 60; i++) {
    if (fc > fd) {
      hi = d;
      d = c;
      fd = fc;
      c = hi - g * (hi - lo);
      fc = f(c);
    } else {
      lo = c;
      c = d;
      fc = fd;
      d = lo + g * (hi - lo);
      fd = f(d);
    }
  }
  const t = (lo + hi) / 2;
  const v = f(t);
  return v > best ? { t: frac(t), value: v } : { t: bestT, value: best };
}

/** Gibbs overshoot as a fraction of the jump (about 0.0895 for large N); 0 for the triangle. */
export function gibbsOvershoot(wave: Wave, A: number, N: number): number {
  const jump = waveJump(wave, A);
  if (jump === 0) return 0;
  return Math.max(0, partialSumMax(wave, A, N).value - A) / jump;
}

/** The limit of the square wave's peak as N grows: (2/π) Si(π) ≈ 1.178980 times A. */
export const GIBBS_PEAK = 1.1789797444721672;

// ---- Fourier transform -----------------------------------------------------------------------

const sinc = (u: number) => (Math.abs(u) < 1e-12 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u));

/** The time signal: rect and burst are centred on 0 with width w, the Gaussian has standard deviation w, the exponential is e^(-t/w) from t = 0. */
export function pulseValue(pulse: Pulse, w: number, f0: number, t: number): number {
  switch (pulse) {
    case 'rect':
      return Math.abs(t) < w / 2 ? 1 : Math.abs(t) === w / 2 ? 0.5 : 0;
    case 'gaussian':
      return Math.exp(-(t * t) / (2 * w * w));
    case 'exponential':
      return t > 0 ? Math.exp(-t / w) : t === 0 ? 0.5 : 0;
    case 'tone-burst':
      return Math.abs(t) <= w / 2 ? Math.cos(TAU * f0 * t) * (Math.abs(t) === w / 2 ? 0.5 : 1) : 0;
  }
}

/** Closed-form X(f). */
export function transformExact(pulse: Pulse, w: number, f0: number, f: number): Complex {
  switch (pulse) {
    case 'rect':
      return { re: w * sinc(f * w), im: 0 };
    case 'gaussian':
      return { re: w * Math.sqrt(TAU) * Math.exp(-2 * Math.PI * Math.PI * w * w * f * f), im: 0 };
    case 'exponential': {
      // w / (1 + i 2π f w)
      const d = 1 + (TAU * f * w) ** 2;
      return { re: w / d, im: (-TAU * f * w * w) / d };
    }
    case 'tone-burst':
      return { re: (w / 2) * (sinc((f - f0) * w) + sinc((f + f0) * w)), im: 0 };
  }
}

export const magnitude = (z: Complex) => Math.hypot(z.re, z.im);

/** Where the signal is (numerically) non-zero: Gaussian and exponential are cut below 1e-6 of their peak. */
export function pulseSupport(pulse: Pulse, w: number): [number, number] {
  const cut = Math.log(1e6);
  switch (pulse) {
    case 'rect':
    case 'tone-burst':
      return [-w / 2, w / 2];
    case 'gaussian':
      return [-w * Math.sqrt(2 * cut), w * Math.sqrt(2 * cut)];
    case 'exponential':
      return [0, w * cut];
  }
}

/** Area under x(t), which is X(0). */
export function pulseArea(pulse: Pulse, w: number, f0: number): number {
  return transformExact(pulse, w, f0, 0).re;
}

/** Highest frequency worth plotting for this pulse, in Hz (capped at 60). */
export function spectrumSpan(pulse: Pulse, w: number, f0: number): number {
  const base = pulse === 'gaussian' ? 0.6 / w : 4 / w;
  return Math.min(60, pulse === 'tone-burst' ? f0 + base : base);
}

/**
 * X(f) by Simpson's rule over the support, with enough points for about 24
 * per cycle of e^(-i2πft) (64 to 4000 intervals).
 */
export function transformNumeric(pulse: Pulse, w: number, f0: number, f: number): Complex {
  const [a, b] = pulseSupport(pulse, w);
  const cycles = (b - a) * (Math.abs(f) + (pulse === 'tone-burst' ? f0 : 0));
  const n = Math.max(64, Math.min(4000, Math.ceil(cycles * 24)));
  // Inside the support the rect and burst have no edge value issue: use the open formula.
  const x = (t: number) => {
    switch (pulse) {
      case 'rect':
        return 1;
      case 'tone-burst':
        return Math.cos(TAU * f0 * t);
      case 'exponential':
        return Math.exp(-t / w);
      case 'gaussian':
        return Math.exp(-(t * t) / (2 * w * w));
    }
  };
  const re = simpsonRule((t) => x(t) * Math.cos(TAU * f * t), a, b, n);
  const im = simpsonRule((t) => -x(t) * Math.sin(TAU * f * t), a, b, n);
  return { re, im };
}

/**
 * Total width of the frequencies f >= 0 where |X(f)| is at least half its
 * peak there, by scanning the closed form: a measure of bandwidth.
 */
export function halfPeakWidth(pulse: Pulse, w: number, f0: number): number {
  const fmax = spectrumSpan(pulse, w, f0) * 1.5;
  const n = 6000;
  const df = fmax / n;
  const mags = Array.from({ length: n + 1 }, (_, i) => magnitude(transformExact(pulse, w, f0, i * df)));
  const peak = Math.max(...mags);
  let width = 0;
  for (let i = 0; i < n; i++) {
    const a = mags[i]! - peak / 2;
    const b = mags[i + 1]! - peak / 2;
    if (a >= 0 && b >= 0) width += df;
    else if (a >= 0 || b >= 0) width += (df * Math.max(a, b)) / Math.abs(a - b); // linear crossing
  }
  return width;
}

/** First frequency above 0 where the closed form reaches zero, or null (Gaussian and exponential never do). */
export function firstSpectralZero(pulse: Pulse, w: number, f0: number): number | null {
  if (pulse === 'rect') return 1 / w;
  if (pulse !== 'tone-burst') return null;
  // Scan for a sign change of the (real) closed form.
  const fmax = spectrumSpan(pulse, w, f0) * 2;
  const n = 8000;
  let prev = transformExact(pulse, w, f0, 0).re;
  for (let i = 1; i <= n; i++) {
    const f = (fmax * i) / n;
    const v = transformExact(pulse, w, f0, f).re;
    if (v === 0) return f;
    if (Math.sign(v) !== Math.sign(prev)) {
      let lo = (fmax * (i - 1)) / n;
      let hi = f;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        const vm = transformExact(pulse, w, f0, mid).re;
        if (Math.sign(vm) === Math.sign(prev)) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    }
    prev = v;
  }
  return null;
}

// ---- Discrete Fourier transform ----------------------------------------------------------------

export const MAX_DFT = 4096;

/** Plain O(N²) DFT: X_k = sum over n of x_n e^(-i 2π k n / N). */
export function dft(x: readonly number[]): Complex[] {
  const N = x.length;
  if (N > MAX_DFT) throw new Error(`At most ${MAX_DFT} points`);
  const out: Complex[] = [];
  for (let k = 0; k < N; k++) {
    let re = 0;
    let im = 0;
    for (let n = 0; n < N; n++) {
      const ang = (-TAU * ((k * n) % N)) / N;
      re += x[n]! * Math.cos(ang);
      im += x[n]! * Math.sin(ang);
    }
    out.push({ re, im });
  }
  return out;
}
