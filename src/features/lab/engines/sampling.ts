import { dft } from './fourier';

/**
 * Sampling and aliasing of one or two tones:
 *   x(t) = sin(2π f1 t) + a2 sin(2π f2 t)
 * sampled at t = k / fs. Sines (not cosines) are used so a tone exactly at
 * fs / 2 is sampled at its zero crossings and vanishes, as the catalogue
 * note says.
 */

export type Tones = { f1: number; f2: number; a2: number };

const TAU = 2 * Math.PI;

/** Seconds of samples in the spectrum: 2 s gives 0.5 Hz bins. */
export const SPECTRUM_SECONDS = 2;
/** Extra seconds of samples on each side of the view used by the reconstruction. */
export const RECONSTRUCTION_PAD = 2;

export function signalValue(p: Tones, t: number): number {
  return Math.sin(TAU * p.f1 * t) + (p.a2 > 0 ? p.a2 * Math.sin(TAU * p.f2 * t) : 0);
}

/**
 * Frequency a tone appears at after sampling: the distance from f to the
 * nearest multiple of fs, which always lies in [0, fs / 2].
 */
export function aliasFrequency(f: number, fs: number): number {
  if (!(fs > 0)) return NaN;
  const a = Math.abs(f - fs * Math.round(f / fs));
  return Math.min(a, fs - a);
}

export function isAliased(f: number, fs: number): boolean {
  return f > fs / 2 + 1e-12;
}

/** Sample times and values with t in [t0, t1]. */
export function sampleSignal(p: Tones, fs: number, t0: number, t1: number): { t: number[]; x: number[] } {
  const k0 = Math.ceil(t0 * fs - 1e-9);
  const k1 = Math.floor(t1 * fs + 1e-9);
  const t: number[] = [];
  const x: number[] = [];
  for (let k = k0; k <= k1 && t.length < 4000; k++) {
    const tk = k / fs;
    t.push(tk);
    x.push(signalValue(p, tk));
  }
  return { t, x };
}

const sinc = (u: number) => (Math.abs(u) < 1e-12 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u));

/**
 * Whittaker–Shannon interpolation: x̂(t) = Σ x[k] sinc(fs t - k), using the
 * samples in [view0 - pad, view1 + pad]. Returns flat [t, x̂, ...] over the
 * view at `points` + 1 evenly spaced times.
 */
export function reconstruct(p: Tones, fs: number, view0: number, view1: number, points: number, pad = RECONSTRUCTION_PAD): number[] {
  const s = sampleSignal(p, fs, view0 - pad, view1 + pad);
  const n = Math.max(2, Math.min(2000, Math.floor(points)));
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = view0 + ((view1 - view0) * i) / n;
    let y = 0;
    for (let k = 0; k < s.t.length; k++) y += s.x[k]! * sinc(fs * t - fs * s.t[k]!);
    out.push(t, y);
  }
  return out;
}

export type SpectrumBin = { f: number; amplitude: number };

/**
 * One-sided amplitude spectrum of SPECTRUM_SECONDS of samples starting at
 * t = 0 (N = round(2 fs) points, bins fs / N = 0.5 Hz apart, from 0 to
 * fs / 2). Scaled so a sine of amplitude 1 on a bin reads 1.
 */
export function sampledSpectrum(p: Tones, fs: number, seconds = SPECTRUM_SECONDS): SpectrumBin[] {
  const N = Math.max(2, Math.round(seconds * fs));
  const x = Array.from({ length: N }, (_, k) => signalValue(p, k / fs));
  const X = dft(x);
  const out: SpectrumBin[] = [];
  for (let k = 0; k <= Math.floor(N / 2); k++) {
    const mag = Math.hypot(X[k]!.re, X[k]!.im);
    const edge = k === 0 || (N % 2 === 0 && k === N / 2);
    out.push({ f: (k * fs) / N, amplitude: (edge ? 1 : 2) * (mag / N) });
  }
  return out;
}

/** Bins standing clearly above the floor. */
export function spectrumPeaks(bins: readonly SpectrumBin[], threshold = 0.05): SpectrumBin[] {
  return bins.filter((b) => b.amplitude > threshold);
}
