import {
  convolutionExact,
  convolutionLength,
  convolutionPeak,
  convolveAt,
  convolveDiscrete,
  shapeArea,
  type ConvolutionPair,
  type SignalShape,
} from '@/features/lab/engines/convolution';
import {
  capturedPower,
  dft,
  firstSpectralZero,
  GIBBS_PEAK,
  gibbsOvershoot,
  halfPeakWidth,
  harmonicPattern,
  magnitude,
  numericCoefficients,
  partialSum,
  partialSumMax,
  pulseArea,
  simpsonRule,
  sineCoefficient,
  transformExact,
  transformNumeric,
  waveValue,
  wavePower,
  type Pulse,
  type Wave,
} from '@/features/lab/engines/fourier';
import { aliasFrequency, isAliased, reconstruct, sampledSpectrum, sampleSignal, signalValue, spectrumPeaks } from '@/features/lab/engines/sampling';
import {
  derivativeAt,
  lagrangeBound,
  radiusOfConvergence,
  taylorCoefficients,
  taylorFunction,
  taylorPolynomial,
  taylorReport,
  type TaylorFunction,
} from '@/features/lab/engines/taylor';
import { seededRandom } from '@/features/lab/engines/random';

const WAVES: Wave[] = ['square', 'sawtooth', 'triangle'];

describe('Fourier series', () => {
  it('has the textbook closed-form coefficients', () => {
    for (let n = 1; n <= 9; n++) {
      expect(sineCoefficient('square', 1, n)).toBeCloseTo(n % 2 ? 4 / (n * Math.PI) : 0, 12);
      expect(sineCoefficient('sawtooth', 1, n)).toBeCloseTo((2 * (-1) ** (n + 1)) / (n * Math.PI), 12);
      expect(sineCoefficient('triangle', 1, n)).toBeCloseTo(n % 2 ? (8 * (-1) ** ((n - 1) / 2)) / (n * n * Math.PI * Math.PI) : 0, 12);
    }
    expect(sineCoefficient('square', 2.5, 3)).toBeCloseTo((4 * 2.5) / (3 * Math.PI), 12);
  });

  it('matches numerical integration of the wave to 1e-6, with no cosine terms', () => {
    for (const wave of WAVES) {
      for (let n = 1; n <= 15; n++) {
        const c = numericCoefficients(wave, 1.3, n);
        expect(Math.abs(c.b - sineCoefficient(wave, 1.3, n))).toBeLessThan(1e-6);
        expect(Math.abs(c.a)).toBeLessThan(1e-6);
      }
    }
  });

  it('converges to the wave away from jumps', () => {
    expect(partialSum('square', 1, 1000, 0.25)).toBeCloseTo(1, 2);
    expect(partialSum('sawtooth', 1, 1000, 0.2)).toBeCloseTo(waveValue('sawtooth', 1, 0.2), 2);
    expect(partialSum('triangle', 2, 200, 0.1)).toBeCloseTo(waveValue('triangle', 2, 0.1), 4);
    // At a jump every partial sum gives the midpoint.
    expect(partialSum('square', 1, 51, 0.5)).toBeCloseTo(0, 10);
  });

  it('shows the Gibbs overshoot of about 9 % of the jump, which does not shrink with N', () => {
    const big = partialSumMax('square', 1, 399).value;
    expect(big).toBeGreaterThan(1.17);
    expect(Math.abs(big - GIBBS_PEAK)).toBeLessThan(2e-3);
    expect(Math.abs(partialSumMax('square', 2, 399).value - 2 * GIBBS_PEAK)).toBeLessThan(4e-3);
    const o25 = gibbsOvershoot('square', 1, 25);
    const o101 = gibbsOvershoot('square', 1, 101);
    expect(o25).toBeGreaterThan(0.08);
    expect(o101).toBeGreaterThan(0.085);
    expect(Math.abs(o101 - 0.0895)).toBeLessThan(2e-3);
    expect(gibbsOvershoot('sawtooth', 1, 101)).toBeGreaterThan(0.08);
    expect(gibbsOvershoot('triangle', 1, 101)).toBe(0);
  });

  it('satisfies Parseval: harmonic power adds up to the wave power', () => {
    for (const wave of WAVES) {
      const P = wavePower(wave, 1.5);
      // Mean square of the wave by quadrature agrees with the closed form.
      const q = simpsonRule((t) => waveValue(wave, 1.5, t + 1e-9) ** 2, 0, 1, 4000);
      expect(q).toBeCloseTo(P, 3);
      expect(capturedPower(wave, 1.5, 1000) / P).toBeGreaterThan(0.995);
      expect(capturedPower(wave, 1.5, 5)).toBeLessThan(P);
    }
    // Square: the fundamental alone holds 8/π² of the power.
    expect(capturedPower('square', 1, 1)).toBeCloseTo(8 / Math.PI ** 2, 12);
  });

  it('names the harmonic pattern of each wave', () => {
    expect(harmonicPattern('square')).toBe('odd-1/n');
    expect(harmonicPattern('sawtooth')).toBe('all-1/n');
    expect(harmonicPattern('triangle')).toBe('odd-1/n2');
  });
});

describe('Fourier transform', () => {
  const PULSES: Pulse[] = ['rect', 'gaussian', 'exponential', 'tone-burst'];

  it('numerical transform matches the closed form', () => {
    for (const pulse of PULSES) {
      for (const w of [0.3, 1, 2.5]) {
        for (const f of [0, 0.37, 1.2, 3.1]) {
          const num = transformNumeric(pulse, w, 4, f);
          const ex = transformExact(pulse, w, 4, f);
          expect(Math.abs(num.re - ex.re)).toBeLessThan(2e-5 * Math.max(1, w));
          expect(Math.abs(num.im - ex.im)).toBeLessThan(2e-5 * Math.max(1, w));
        }
      }
    }
  });

  it('gives the known shapes', () => {
    // Rect: w sinc(f w), zero at f = 1/w.
    expect(transformExact('rect', 2, 0, 0.25).re).toBeCloseTo((2 * Math.sin(Math.PI * 0.5)) / (Math.PI * 0.5), 12);
    expect(magnitude(transformExact('rect', 2, 0, 0.5))).toBeLessThan(1e-12);
    expect(firstSpectralZero('rect', 0.5, 0)).toBe(2);
    // Gaussian with standard deviation w stays Gaussian.
    expect(transformExact('gaussian', 1, 0, 0.3).re).toBeCloseTo(Math.sqrt(2 * Math.PI) * Math.exp(-2 * Math.PI ** 2 * 0.09), 12);
    // e^(-t/w) u(t): |X| = 1 / sqrt(a² + (2πf)²) with a = 1/w.
    const a = 1 / 0.8;
    expect(magnitude(transformExact('exponential', 0.8, 0, 1.5))).toBeCloseTo(1 / Math.sqrt(a * a + (2 * Math.PI * 1.5) ** 2), 12);
    // The burst peaks near its carrier.
    expect(magnitude(transformExact('tone-burst', 3, 4, 4))).toBeGreaterThan(magnitude(transformExact('tone-burst', 3, 4, 0)));
  });

  it('X(0) is the area under x(t)', () => {
    for (const pulse of PULSES) {
      const area = simpsonRule((t) => pulseAreaIntegrand(pulse, t), pulse === 'exponential' ? 0 : -8, 8, 16000);
      expect(pulseArea(pulse, 1, 4)).toBeCloseTo(area, 3);
    }
    expect(pulseArea('rect', 1.7, 0)).toBeCloseTo(1.7, 12);
    expect(pulseArea('gaussian', 1, 0)).toBeCloseTo(Math.sqrt(2 * Math.PI), 12);
    expect(pulseArea('tone-burst', 1, 0)).toBeCloseTo(1, 12);
  });

  it('narrower pulses have wider spectra: width x bandwidth is constant', () => {
    for (const pulse of ['rect', 'gaussian', 'exponential'] as const) {
      const p1 = 0.5 * halfPeakWidth(pulse, 0.5, 0);
      const p2 = 2 * halfPeakWidth(pulse, 2, 0);
      expect(p1).toBeCloseTo(p2, 2);
    }
    // sinc(u) = 1/2 at u ≈ 0.6034.
    expect(halfPeakWidth('rect', 1, 0)).toBeCloseTo(0.6034, 2);
  });

  it('DFT of a sampled cosine peaks at its bin', () => {
    const N = 32;
    const x = Array.from({ length: N }, (_, n) => Math.cos((2 * Math.PI * 5 * n) / N));
    const X = dft(x);
    expect(magnitude(X[5]!)).toBeCloseTo(N / 2, 9);
    expect(magnitude(X[N - 5]!)).toBeCloseTo(N / 2, 9);
    for (let k = 0; k < N; k++) if (k !== 5 && k !== N - 5) expect(magnitude(X[k]!)).toBeLessThan(1e-9);
  });
});

function pulseAreaIntegrand(pulse: Pulse, t: number): number {
  switch (pulse) {
    case 'rect':
      return Math.abs(t) < 0.5 ? 1 : Math.abs(t) === 0.5 ? 0.5 : 0;
    case 'gaussian':
      return Math.exp(-(t * t) / 2);
    case 'exponential':
      return Math.exp(-t);
    case 'tone-burst':
      return Math.abs(t) <= 0.5 ? Math.cos(2 * Math.PI * 4 * t) * (Math.abs(t) === 0.5 ? 0.5 : 1) : 0;
  }
}

describe('sampling and aliasing', () => {
  it('folds frequencies into [0, fs/2]', () => {
    expect(aliasFrequency(7, 10)).toBeCloseTo(3, 12);
    expect(aliasFrequency(13, 10)).toBeCloseTo(3, 12);
    expect(aliasFrequency(5, 10)).toBeCloseTo(5, 12);
    expect(aliasFrequency(3, 10)).toBeCloseTo(3, 12);
    expect(aliasFrequency(20, 10)).toBeCloseTo(0, 12);
    expect(aliasFrequency(29.5, 12)).toBeCloseTo(5.5, 12);
    expect(isAliased(7, 10)).toBe(true);
    expect(isAliased(5, 10)).toBe(false);
  });

  it('samples at k / fs, and an aliased tone gives the same samples as its alias', () => {
    const s = sampleSignal({ f1: 7, f2: 0, a2: 0 }, 10, 0, 1);
    expect(s.t).toHaveLength(11);
    s.t.forEach((t, i) => {
      expect(t).toBeCloseTo(i / 10, 12);
      // sin(2π·7t) = -sin(2π·3t) at t = k/10.
      expect(s.x[i]).toBeCloseTo(-Math.sin(2 * Math.PI * 3 * t), 9);
    });
  });

  it('puts DFT peaks at the alias frequencies with the right amplitudes', () => {
    const peaks = spectrumPeaks(sampledSpectrum({ f1: 7, f2: 2, a2: 0.5 }, 10));
    expect(peaks.map((p) => p.f)).toEqual([2, 3]);
    expect(peaks[0]!.amplitude).toBeCloseTo(0.5, 9);
    expect(peaks[1]!.amplitude).toBeCloseTo(1, 9);
    const bins = sampledSpectrum({ f1: 3, f2: 0, a2: 0 }, 12.5);
    expect(bins[1]!.f - bins[0]!.f).toBeCloseTo(0.5, 12);
    // 25 samples: the last bin is 6 Hz, just below fs / 2 = 6.25 Hz.
    expect(bins.at(-1)!.f).toBeCloseTo(6, 12);
    // A tone at exactly fs/2 is sampled at its zero crossings and vanishes.
    expect(spectrumPeaks(sampledSpectrum({ f1: 5, f2: 0, a2: 0 }, 10))).toEqual([]);
  });

  it('sinc reconstruction recovers a band-limited tone and draws the alias otherwise', () => {
    const p = { f1: 3, f2: 1.5, a2: 0.4 };
    const r = reconstruct(p, 10, 0, 1, 50);
    for (let i = 0; i < r.length; i += 2) {
      const t = r[i]!;
      if (t > 0.2 && t < 0.8) expect(Math.abs(r[i + 1]! - signalValue(p, t))).toBeLessThan(0.05);
    }
    const alias = reconstruct({ f1: 7, f2: 0, a2: 0 }, 10, 0, 1, 50);
    for (let i = 0; i < alias.length; i += 2) {
      const t = alias[i]!;
      if (t > 0.2 && t < 0.8) expect(Math.abs(alias[i + 1]! + Math.sin(2 * Math.PI * 3 * t))).toBeLessThan(0.05);
    }
  });
});

describe('Taylor series', () => {
  const FNS: TaylorFunction[] = ['sin', 'cos', 'exp', 'ln1p', 'geometric'];

  it('has exact coefficients', () => {
    const c = taylorCoefficients('exp', 0, 8);
    let fact = 1;
    c.forEach((ck, k) => {
      if (k > 0) fact *= k;
      expect(ck).toBeCloseTo(1 / fact, 15);
    });
    taylorCoefficients('sin', 0, 5).forEach((ck, k) => expect(ck).toBeCloseTo([0, 1, 0, -1 / 6, 0, 1 / 120][k]!, 15));
    expect(taylorCoefficients('ln1p', 0, 4).map((v) => Number(v.toFixed(12)))).toEqual([0, 1, -0.5, Number((1 / 3).toFixed(12)), -0.25]);
    // Coefficients equal f^(k)(a)/k! for every function.
    for (const fn of FNS) {
      const a = fn === 'geometric' ? -0.4 : 0.3;
      let f = 1;
      taylorCoefficients(fn, a, 7).forEach((ck, k) => {
        if (k > 0) f *= k;
        expect(ck).toBeCloseTo(derivativeAt(fn, k, a) / f, 10);
      });
    }
  });

  it('the geometric polynomial is the finite geometric sum', () => {
    for (const x of [-0.9, -0.3, 0.2, 0.7]) {
      for (const n of [0, 3, 10]) expect(taylorPolynomial('geometric', 0, n, x)).toBeCloseTo((1 - x ** (n + 1)) / (1 - x), 12);
    }
  });

  it('never exceeds the Lagrange bound', () => {
    const rnd = seededRandom(42);
    for (const fn of FNS) {
      for (let trial = 0; trial < 200; trial++) {
        const n = Math.floor(rnd() * 16);
        let a: number;
        let x: number;
        if (fn === 'ln1p') {
          a = -0.6 + rnd() * 2.5;
          x = -0.9 + rnd() * 3.5;
        } else if (fn === 'geometric') {
          a = -2 + rnd() * 2.4;
          x = -3 + rnd() * 3.9;
        } else {
          a = -3 + rnd() * 6;
          x = -6 + rnd() * 12;
        }
        const err = Math.abs(taylorFunction(fn, x) - taylorPolynomial(fn, a, n, x));
        const bound = lagrangeBound(fn, a, n, x);
        expect(err).toBeLessThanOrEqual(bound * (1 + 1e-9) + 1e-12 * Math.max(1, Math.abs(taylorFunction(fn, x))));
      }
    }
  });

  it('the sin bound uses the exact maximum of the derivative', () => {
    // d/dx sin = cos, which is at most cos(0.1) on [0.1, 0.2], below 1.
    expect(lagrangeBound('sin', 0.1, 0, 0.2)).toBeCloseTo(Math.cos(0.1) * 0.1, 12);
    // A peak inside the interval gives M = 1.
    expect(lagrangeBound('sin', -0.1, 0, 0.2)).toBeCloseTo(0.3, 12);
  });

  it('converges inside the radius and diverges outside it', () => {
    expect(radiusOfConvergence('ln1p', 0)).toBe(1);
    expect(radiusOfConvergence('geometric', -1)).toBe(2);
    expect(radiusOfConvergence('exp', 3)).toBe(Infinity);
    const inside = [2, 6, 12].map((n) => taylorReport('ln1p', 0, n, 0.5).error);
    expect(inside[2]!).toBeLessThan(inside[1]!);
    expect(inside[1]!).toBeLessThan(inside[0]!);
    const outside = [4, 8, 16].map((n) => taylorReport('ln1p', 0, n, 1.5).error);
    expect(outside[2]!).toBeGreaterThan(outside[1]!);
    expect(outside[1]!).toBeGreaterThan(outside[0]!);
    const geo = [4, 8, 16].map((n) => taylorReport('geometric', 0, n, -1.5).error);
    expect(geo[2]!).toBeGreaterThan(geo[0]!);
    expect(taylorReport('geometric', 0, 4, -1.5).inside).toBe(false);
    expect(taylorReport('exp', 0, 20, 3).error).toBeLessThan(1e-6);
  });
});

describe('convolution', () => {
  const pair = (x: SignalShape, wx: number, h: SignalShape, wh: number): ConvolutionPair => ({ x, wx, h, wh });

  it('convolves lists', () => {
    expect(convolveDiscrete([1, 2, 3], [1, 1])).toEqual([1, 3, 5, 3]);
    expect(convolveDiscrete([1, 2, 3], [1])).toEqual([1, 2, 3]);
    expect(convolveDiscrete([0, 1], [2, 3, 4])).toEqual([0, 2, 3, 4]);
    expect(convolveDiscrete([], [1])).toEqual([]);
  });

  it('rect * rect is a trapezoid with peak min(wx, wh) and duration wx + wh', () => {
    const p = pair('rect', 1, 'rect', 0.4);
    for (const t of [-0.5, 0, 0.2, 0.4, 0.7, 1, 1.2, 1.4, 2]) expect(convolveAt(p, t)).toBeCloseTo(convolutionExact(p, t)!, 9);
    expect(convolutionPeak(p).value).toBeCloseTo(0.4, 6);
    expect(convolutionLength(p)).toBeCloseTo(1.4, 12);
    expect(convolveAt(p, 1.4001)).toBe(0);
    expect(convolutionPeak(pair('rect', 1, 'rect', 1)).value).toBeCloseTo(1, 6);
  });

  it('matches the exponential closed forms', () => {
    for (const p of [pair('exp', 0.5, 'rect', 1), pair('rect', 1, 'exp', 0.5), pair('exp', 0.5, 'exp', 1.2), pair('exp', 0.7, 'exp', 0.7)]) {
      for (const t of [0.1, 0.5, 1, 1.7, 3]) expect(convolveAt(p, t)).toBeCloseTo(convolutionExact(p, t)!, 6);
    }
    // Equal time constants: t e^(-t/τ) peaks at τ with value τ/e.
    const eq = convolutionPeak(pair('exp', 0.7, 'exp', 0.7));
    expect(eq.t).toBeCloseTo(0.7, 4);
    expect(eq.value).toBeCloseTo(0.7 / Math.E, 6);
    // Exponential through a rectangle peaks at the end of the rectangle: τ(1 - e^(-w/τ)).
    expect(convolutionPeak(pair('rect', 1, 'exp', 0.5)).value).toBeCloseTo(0.5 * (1 - Math.exp(-2)), 6);
    expect(convolutionExact(pair('triangle', 1, 'rect', 1), 0.5)).toBeNull();
  });

  it('is commutative and multiplies areas', () => {
    const shapes: SignalShape[] = ['rect', 'exp', 'triangle'];
    for (const x of shapes) {
      for (const h of shapes) {
        const p = pair(x, 0.8, h, 0.5);
        const q = pair(h, 0.5, x, 0.8);
        for (const t of [0.3, 0.9, 1.25]) expect(convolveAt(p, t)).toBeCloseTo(convolveAt(q, t), 9);
        const T = convolutionLength(p);
        const area = simpsonRule((t) => convolveAt(p, t), 0, T, 2000);
        expect(area).toBeCloseTo(shapeArea(x, 0.8) * shapeArea(h, 0.5), 4);
      }
    }
  });

  it('triangle * triangle peaks at the middle', () => {
    // Two unit triangles of base 1: the peak at t = 1 is ∫ tri(τ)² dτ = 1/3.
    const peak = convolutionPeak(pair('triangle', 1, 'triangle', 1));
    expect(peak.t).toBeCloseTo(1, 4);
    expect(peak.value).toBeCloseTo(1 / 3, 6);
  });
});
