import {
  analyzeFilter,
  analyzeOpAmp,
  bodeSweep,
  bodeWindow,
  clip,
  feedbackFraction,
  formatHz,
  halfPowerFrequencies,
  idealGains,
  loopFactor,
  opAmpOutput,
  rcCutoff,
  response,
  rlcQ,
  rlcResonance,
  slopePerDecade,
  toneWaveforms,
  type FilterKind,
  type OpAmpConfig,
  type OpAmpParams,
} from '@/features/lab/engines/analog';
import { solveOde } from '@/features/lab/engines/ode';

const ideal: OpAmpParams = { Rin: 10, Rf: 47, vin: 1, v2: 0.5, vsat: 15, logA: 12 };

describe('op-amp gains', () => {
  it('matches the textbook ideal gains', () => {
    expect(idealGains('inverting', 10, 47)).toEqual({ g1: -4.7, g2: 0 });
    expect(idealGains('non-inverting', 10, 47).g1).toBeCloseTo(5.7, 12);
    expect(idealGains('follower', 10, 47)).toEqual({ g1: 1, g2: 0 });
    expect(idealGains('summing', 10, 20)).toEqual({ g1: -2, g2: -2 });
    expect(idealGains('difference', 10, 20)).toEqual({ g1: -2, g2: 2 });
  });

  it('uses the right feedback fraction for each configuration', () => {
    expect(feedbackFraction('inverting', 10, 40)).toBeCloseTo(0.2, 12);
    expect(feedbackFraction('non-inverting', 10, 40)).toBeCloseTo(0.2, 12);
    expect(feedbackFraction('difference', 10, 40)).toBeCloseTo(0.2, 12);
    expect(feedbackFraction('follower', 10, 40)).toBe(1);
    // Two 10k inputs in parallel (5k) against 40k.
    expect(feedbackFraction('summing', 10, 40)).toBeCloseTo(5 / 45, 12);
    // Non-inverting: the ideal gain is exactly the noise gain 1 / beta.
    expect(1 / feedbackFraction('non-inverting', 10, 47)).toBeCloseTo(idealGains('non-inverting', 10, 47).g1, 12);
  });

  it('with a huge open-loop gain the output is the ideal one', () => {
    for (const config of ['inverting', 'non-inverting', 'follower', 'summing', 'difference'] as OpAmpConfig[]) {
      const a = analyzeOpAmp(config, ideal);
      expect(a.actualGain).toBeCloseTo(a.idealGain, 9);
      expect(Math.abs(a.gainErrorPct)).toBeLessThan(1e-8);
    }
    // vout(t) = -4.7 sin + 0 at the 1 kHz quarter period (t = 0.25 ms).
    expect(opAmpOutput('inverting', ideal, 0.25)).toBeCloseTo(-4.7, 9);
    // Summing: -(47/10)(1 + 0.5) at the crest.
    expect(opAmpOutput('summing', ideal, 0.25)).toBeCloseTo(-4.7 * 1.5, 9);
    // Difference: (47/10)(0.5 - 1) at the crest.
    expect(opAmpOutput('difference', ideal, 0.25)).toBeCloseTo(4.7 * (0.5 - 1), 9);
  });

  it('a finite open-loop gain lowers the gain by A beta / (1 + A beta)', () => {
    const p = { ...ideal, logA: 3 };
    const a = analyzeOpAmp('non-inverting', p);
    const beta = 10 / 57;
    expect(a.beta).toBeCloseTo(beta, 12);
    expect(a.actualGain).toBeCloseTo(5.7 * ((1000 * beta) / (1 + 1000 * beta)), 12);
    // Also equal to A / (1 + A beta), the classic non-inverting formula.
    expect(a.actualGain).toBeCloseTo(1000 / (1 + 1000 * beta), 12);
    expect(a.gainErrorPct).toBeCloseTo(-100 / (1 + 1000 * beta), 12);
    // Follower with A = 100: 100 / 101.
    expect(analyzeOpAmp('follower', { ...p, logA: 2 }).actualGain).toBeCloseTo(100 / 101, 12);
    // Error shrinks monotonically as A grows.
    const errs = [2, 3, 4, 5, 6].map((logA) => Math.abs(analyzeOpAmp('inverting', { ...p, logA }).gainErrorPct));
    for (let i = 1; i < errs.length; i++) expect(errs[i]!).toBeLessThan(errs[i - 1]!);
    expect(loopFactor(1e9, 0.5)).toBeCloseTo(1, 8);
  });

  it('solves the circuit equations directly for a finite gain', () => {
    // Inverting stage: v- = (vin Rf + vout Rin) / (Rin + Rf), v+ = 0, vout = A (v+ - v-).
    const A = 500;
    const Rin = 10;
    const Rf = 47;
    const vin = 1;
    const vout = -(A * vin * Rf) / (Rin + Rf) / (1 + (A * Rin) / (Rin + Rf));
    expect(analyzeOpAmp('inverting', { ...ideal, logA: Math.log10(A) }).actualGain * vin).toBeCloseTo(vout, 10);
  });

  it('clips at the rails', () => {
    const p = { ...ideal, vin: 4, vsat: 12 };
    const a = analyzeOpAmp('inverting', p);
    expect(a.peakUnclipped).toBeCloseTo(18.8, 6);
    expect(a.peakOut).toBe(12);
    expect(a.clips).toBe(true);
    expect(opAmpOutput('inverting', p, 0.25)).toBe(-12);
    expect(clip(20, 5)).toBe(5);
    expect(clip(-20, 5)).toBe(-5);
    const small = analyzeOpAmp('inverting', ideal);
    expect(small.clips).toBe(false);
    expect(small.peakOut).toBeCloseTo(4.7, 9);
    // DC from v2 adds to the peak: |-4.7| x 1 + |4.7 x 0.5|.
    expect(analyzeOpAmp('difference', ideal).peakOut).toBeCloseTo(4.7 + 2.35, 9);
  });
});

describe('RC filters', () => {
  const p = { R: 1, C: 100, L: 1 };

  it('has its cutoff at 1/(2 pi RC) in kilohm and nanofarad', () => {
    expect(rcCutoff(p)).toBeCloseTo(1591.549, 3);
    expect(analyzeFilter('rc-low', p).fChar).toBeCloseTo(1591.549, 3);
  });

  it('is 3.01 dB down at the cutoff, with -45 or +45 degrees', () => {
    const fc = rcCutoff(p);
    const low = response('rc-low', p, fc);
    expect(low.mag).toBeCloseTo(Math.SQRT1_2, 12);
    expect(low.db).toBeCloseTo(-3.0103, 4);
    expect(low.phaseDeg).toBeCloseTo(-45, 10);
    const high = response('rc-high', p, fc);
    expect(high.mag).toBeCloseTo(Math.SQRT1_2, 12);
    expect(high.phaseDeg).toBeCloseTo(45, 10);
  });

  it('passes and blocks the right ends of the spectrum', () => {
    const fc = rcCutoff(p);
    expect(response('rc-low', p, fc / 1e4).mag).toBeCloseTo(1, 6);
    expect(response('rc-high', p, fc * 1e4).mag).toBeCloseTo(1, 6);
    expect(response('rc-low', p, 0).mag).toBe(1);
    expect(response('rc-high', p, 0).mag).toBe(0);
  });

  it('rolls off at 20 dB per decade far past the corner', () => {
    const fc = rcCutoff(p);
    expect(slopePerDecade('rc-low', p, fc * 1000)).toBeCloseTo(-20, 4);
    expect(slopePerDecade('rc-high', p, fc / 10000)).toBeCloseTo(20, 4);
  });

  it('agrees with an RK4 time-domain simulation: a sine at fc settles to 0.707', () => {
    const RC = 1e3 * 100e-9;
    const fc = rcCutoff(p);
    const T = 1 / fc;
    // dv/dt = (vin - v) / RC, run 20 time constants plus whole periods.
    const periods = Math.ceil((20 * RC) / T) + 2;
    const sol = solveOde((t, y) => [(Math.sin(2 * Math.PI * fc * t) - y[0]!) / RC], [0], 0, periods * T, T / 400);
    const lastPeriod = sol.y.slice(-401).map((s) => s[0]!);
    const amplitude = (Math.max(...lastPeriod) - Math.min(...lastPeriod)) / 2;
    expect(amplitude).toBeCloseTo(Math.SQRT1_2, 3);
  });
});

describe('RLC filters', () => {
  // f0 = 1 / (2 pi sqrt(10 mH x 100 nF)) = 5032.9 Hz, Q = sqrt(L/C) / R = 316.2 / 100.
  const p = { R: 0.1, L: 10, C: 100 };

  it('computes f0, Q and the bandwidth', () => {
    const f0 = rlcResonance(p);
    expect(f0).toBeCloseTo(5032.92, 1);
    const Q = rlcQ(p);
    expect(Q).toBeCloseTo(Math.sqrt(1e-2 / 1e-7) / 100, 10);
    const a = analyzeFilter('rlc-band', p);
    expect(a.bandwidth).toBeCloseTo(f0 / Q, 6);
    // Bandwidth of a series RLC is R / (2 pi L).
    expect(a.bandwidth).toBeCloseTo(100 / (2 * Math.PI * 1e-2), 6);
    expect(a.zeta).toBeCloseTo(1 / (2 * Q), 12);
  });

  it('band-pass: unity gain and zero phase at f0, -3 dB at the half-power points', () => {
    const f0 = rlcResonance(p);
    const Q = rlcQ(p);
    const peak = response('rlc-band', p, f0);
    expect(peak.mag).toBeCloseTo(1, 12);
    expect(peak.phaseDeg).toBeCloseTo(0, 8);
    const [fl, fh] = halfPowerFrequencies(f0, Q);
    expect(response('rlc-band', p, fl).mag).toBeCloseTo(Math.SQRT1_2, 10);
    expect(response('rlc-band', p, fh).mag).toBeCloseTo(Math.SQRT1_2, 10);
    expect(response('rlc-band', p, fl).phaseDeg).toBeCloseTo(45, 8);
    expect(response('rlc-band', p, fh).phaseDeg).toBeCloseTo(-45, 8);
    expect(fh - fl).toBeCloseTo(f0 / Q, 6);
    expect(fl * fh).toBeCloseTo(f0 * f0, 3);
    // Nothing beats the peak.
    for (const f of [f0 * 0.9, f0 * 0.99, f0 * 1.01, f0 * 1.1]) expect(response('rlc-band', p, f).mag).toBeLessThan(1);
  });

  it('low-pass gain at f0 is Q (with -90 degrees); high-pass likewise with +90', () => {
    const f0 = rlcResonance(p);
    const Q = rlcQ(p);
    expect(response('rlc-low', p, f0).mag).toBeCloseTo(Q, 9);
    expect(response('rlc-low', p, f0).phaseDeg).toBeCloseTo(-90, 8);
    expect(response('rlc-high', p, f0).mag).toBeCloseTo(Q, 9);
    expect(response('rlc-high', p, f0).phaseDeg).toBeCloseTo(90, 8);
  });

  it('notch: zero at f0, unity far away', () => {
    const f0 = rlcResonance(p);
    expect(response('rlc-notch', p, f0).mag).toBeLessThan(1e-9);
    expect(response('rlc-notch', p, f0 / 1000).mag).toBeCloseTo(1, 5);
    expect(response('rlc-notch', p, f0 * 1000).mag).toBeCloseTo(1, 5);
  });

  it('rolls off at 40 dB per decade far past resonance', () => {
    const f0 = rlcResonance(p);
    expect(slopePerDecade('rlc-low', p, f0 * 1000)).toBeCloseTo(-40, 3);
    expect(slopePerDecade('rlc-high', p, f0 / 10000)).toBeCloseTo(40, 3);
    // Band-pass skirts are only first order on each side.
    expect(slopePerDecade('rlc-band', p, f0 * 1000)).toBeCloseTo(-20, 3);
  });

  it('the sweep resolves a very sharp peak', () => {
    // Q = sqrt(0.1 / 1e-9) / 10 = 1000: bandwidth 0.1 % of f0.
    const sharp = { R: 0.01, L: 100, C: 1 };
    expect(rlcQ(sharp)).toBeCloseTo(1000, 6);
    const w = bodeWindow('rlc-band', sharp);
    const { magnitude } = bodeSweep('rlc-band', sharp, w.min, w.max);
    let best = -Infinity;
    for (let i = 1; i < magnitude.length; i += 2) best = Math.max(best, magnitude[i]!);
    expect(best).toBeCloseTo(0, 6);
    // x values increase.
    for (let i = 2; i < magnitude.length; i += 2) expect(magnitude[i]!).toBeGreaterThanOrEqual(magnitude[i - 2]!);
  });
});

describe('helpers', () => {
  it('builds steady-state tone waveforms from |H| and phase', () => {
    const p = { R: 1, C: 100, L: 1 };
    const fc = rcCutoff(p);
    const { input, output } = toneWaveforms('rc-low', p, fc, 1, 400);
    expect(input[1]).toBeCloseTo(0, 12);
    const outs = output.filter((_, i) => i % 2 === 1);
    expect(Math.max(...outs)).toBeCloseTo(Math.SQRT1_2, 4);
    // Output lags by 45 degrees: at t = 0 it is sin(-pi/4) x 0.707 = -0.5.
    expect(output[1]).toBeCloseTo(-0.5, 10);
  });

  it('formats frequencies for a log axis', () => {
    expect(formatHz(10)).toBe('10');
    expect(formatHz(1000)).toBe('1k');
    expect(formatHz(15849)).toBe('15.8k');
    expect(formatHz(1e6)).toBe('1M');
    expect(formatHz(0.5)).toBe('0.5');
  });

  it('every kind gives finite responses across its window', () => {
    const p = { R: 0.5, L: 20, C: 50 };
    for (const kind of ['rc-low', 'rc-high', 'rlc-low', 'rlc-high', 'rlc-band', 'rlc-notch'] as FilterKind[]) {
      const w = bodeWindow(kind, p);
      const { magnitude, phase } = bodeSweep(kind, p, w.min, w.max);
      expect(magnitude.length).toBeGreaterThan(400);
      expect(magnitude.every((v) => Number.isFinite(v))).toBe(true);
      expect(phase.filter((v) => !Number.isNaN(v)).every((v) => Number.isFinite(v))).toBe(true);
    }
  });
});
