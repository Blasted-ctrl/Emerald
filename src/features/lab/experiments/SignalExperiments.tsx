import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { SegmentedControl, Text } from '@/components/ui';
import { space } from '@/theme/tokens';

import {
  convolutionExact,
  convolutionLength,
  convolutionPeak,
  convolveAt,
  convolveCurve,
  SHAPE_LABELS,
  shapeLength,
  shapeValue,
  type ConvolutionPair,
} from '../engines/convolution';
import {
  capturedPower,
  firstSpectralZero,
  gibbsOvershoot,
  halfPeakWidth,
  magnitude,
  numericCoefficients,
  partialSum,
  pulseArea,
  pulseValue,
  sineCoefficient,
  spectrumSpan,
  transformExact,
  transformNumeric,
  waveJump,
  wavePower,
  waveValue,
} from '../engines/fourier';
import { formatNumber, viewportFromRanges, type Viewport } from '../engines/plot';
import { aliasFrequency, isAliased, reconstruct, sampledSpectrum, sampleSignal, signalValue } from '../engines/sampling';
import { radiusOfConvergence, TAYLOR_LABELS, taylorFunction, taylorPolynomial, taylorReport, type TaylorFunction } from '../engines/taylor';
import {
  SIGNAL_SHAPES,
  variableValue,
  withVariable,
  type ConvolutionViz,
  type FourierSeriesViz,
  type FourierTransformViz,
  type Pulse,
  type Range,
  type SamplingViz,
  type TaylorViz,
  type Variable,
  type Wave,
} from '../schema';
import { ExperimentFrame, PanelSection, Readout, useLabLayout } from '../ui/Panel';
import { PlotCanvas, type PlotLayer } from '../ui/PlotCanvas';
import { PlayerControls, type Speed } from '../ui/Player';
import { snapToStep } from '../ui/VariableSlider';
import { HIDDEN_TEXT, useViewport, VariablesPanel, type ExperimentProps } from './shared';

/** Viewport that follows the data until the student pans or zooms. */
function useFollowViewport(auto: Viewport): [Viewport, (u: Viewport | ((v: Viewport) => Viewport)) => void, () => void] {
  const [manual, setManual] = useState<Viewport | null>(null);
  const viewport = manual ?? auto;
  const set = (u: Viewport | ((v: Viewport) => Viewport)) => setManual((m) => (typeof u === 'function' ? u(m ?? auto) : u));
  return [viewport, set, () => setManual(null)];
}

/** Two stacked plots share the canvas height. */
function splitHeights(canvasHeight: number): [number, number] {
  const top = Math.max(220, Math.round(canvasHeight * 0.58));
  return [top, Math.max(170, canvasHeight - top - space[3])];
}

const fmt = (v: number, d = 4) => formatNumber(v, d);

// ---- Fourier series --------------------------------------------------------------------------

const WAVE_OPTIONS: { value: Wave; label: string }[] = [
  { value: 'square', label: 'Square' },
  { value: 'sawtooth', label: 'Sawtooth' },
  { value: 'triangle', label: 'Triangle' },
];

const COEFFICIENT_TEXT: Record<Wave, string> = {
  square: '4A / (nπ), odd n',
  sawtooth: '2A (-1)^(n+1) / (nπ)',
  triangle: '±8A / (nπ)², odd n',
};

export function FourierSeriesExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<FourierSeriesViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const wave = viz.params.wave;
  const N = Math.max(1, Math.round(variableValue(viz, 'N', 1)));
  const A = variableValue(viz, 'A', 1);
  const [timeH, specH] = splitHeights(canvasHeight);

  const data = useMemo(() => {
    const target: number[] = [];
    const sum: number[] = [];
    const samples = 1600;
    for (let i = 0; i <= samples; i++) {
      const t = (2 * i) / samples;
      target.push(t, waveValue(wave, A, t));
      sum.push(t, partialSum(wave, A, N, t));
    }
    // The last harmonic that is actually present, to show what it adds.
    let last = N;
    while (last > 1 && sineCoefficient(wave, A, last) === 0) last--;
    const bLast = sineCoefficient(wave, A, last);
    const term: number[] = [];
    for (let i = 0; i <= 800; i++) {
      const t = (2 * i) / 800;
      term.push(t, bLast * Math.sin(2 * Math.PI * last * t));
    }
    const shown = Math.min(60, Math.max(N, 15));
    const kept: number[] = [];
    const dropped: number[] = [];
    let gap = 0;
    for (let k = 1; k <= shown; k++) {
      const b = Math.abs(sineCoefficient(wave, A, k));
      (k <= N ? kept : dropped).push(k, 0, k, b);
      if (k <= N) gap = Math.max(gap, Math.abs(numericCoefficients(wave, A, k, 512).b - sineCoefficient(wave, A, k)));
    }
    const power = wavePower(wave, A);
    const captured = capturedPower(wave, A, N);
    return {
      target,
      sum,
      term,
      last,
      kept,
      dropped,
      shown,
      gap,
      fraction: captured / power,
      rms: Math.sqrt(Math.max(0, power - captured)),
      overshoot: gibbsOvershoot(wave, A, N),
      nonZero: Array.from({ length: N }, (_, i) => sineCoefficient(wave, A, i + 1)).filter((b) => b !== 0).length,
    };
  }, [wave, A, N]);

  const [timeView, setTimeView, resetTime] = useFollowViewport({ xMin: 0, xMax: 2, yMin: -1.5 * A, yMax: 1.5 * A });
  const b1 = Math.abs(sineCoefficient(wave, A, 1));
  const specView: Viewport = { xMin: 0, xMax: data.shown + 1, yMin: -0.06 * b1, yMax: 1.18 * b1 };

  const timeLayers = useMemo<PlotLayer[]>(
    () => [
      { kind: 'line', points: data.term, tone: 'faint', width: 1 },
      { kind: 'line', points: data.target, tone: 'secondary', width: 1.25, dashed: true },
      { kind: 'line', points: data.sum, tone: 'accent', width: 2.25 },
    ],
    [data],
  );
  const specLayers = useMemo<PlotLayer[]>(
    () => [
      { kind: 'segments', segments: data.dropped, tone: 'faint', width: 3 },
      { kind: 'segments', segments: data.kept, tone: 'accent', width: 3 },
    ],
    [data],
  );

  const timePlot = (
    <PlotCanvas
      viewport={timeView}
      onViewportChange={compact ? undefined : setTimeView}
      onResetView={resetTime}
      height={compact ? compactHeight : timeH}
      layers={timeLayers}
      xLabel="t (s)"
      yLabel="x(t)"
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={hidden ? 'Partial sum plot, hidden' : `${wave} wave and its Fourier partial sum with ${N} harmonics`}
    />
  );
  const canvas = compact ? (
    timePlot
  ) : (
    <View style={{ gap: space[3] }}>
      {timePlot}
      <PlotCanvas
        viewport={specView}
        height={specH}
        layers={specLayers}
        xLabel="harmonic n"
        yLabel="|bn|"
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={hidden ? 'Spectrum, hidden' : `Harmonic amplitudes, the first ${N} kept`}
      />
      {!hidden ? (
        <Text variant="caption" tone="muted">
          Dashed: the wave. Solid: the sum of harmonics 1 to {N}. Faint: harmonic {data.last}, the last one added.
        </Text>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Wave">
        <SegmentedControl accessibilityLabel="Wave" value={wave} onChange={(w) => onChange({ ...viz, params: { wave: w } })} options={WAVE_OPTIONS} />
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} />
      {!hidden ? (
        <PanelSection title="Series">
          <Readout
            rows={[
              { label: 'bn', value: COEFFICIENT_TEXT[wave] },
              { label: 'Non-zero terms kept', value: String(data.nonZero) },
              { label: 'Power captured', value: `${fmt(100 * data.fraction, 4)} %`, key: true },
              { label: 'RMS error', value: fmt(data.rms, 3) },
              { label: 'Overshoot at the jump', value: waveJump(wave, A) ? `${fmt(100 * data.overshoot, 3)} % of the jump` : 'none (no jump)' },
              { label: 'Numerical bn, largest gap', value: fmt(data.gap, 2) },
            ]}
          />
          <Text variant="caption" tone="muted">
            Power captured is Parseval: the sum of bn² / 2 over the wave’s mean square.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Fourier transform -----------------------------------------------------------------------

const PULSE_OPTIONS: { value: Pulse; label: string }[] = [
  { value: 'rect', label: 'Rectangle' },
  { value: 'gaussian', label: 'Gaussian' },
  { value: 'exponential', label: 'Exponential' },
  { value: 'tone-burst', label: 'Burst' },
];

export function FourierTransformExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<FourierTransformViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const pulse = viz.params.pulse;
  const w = variableValue(viz, 'w', 1);
  const f0 = pulse === 'tone-burst' ? variableValue(viz, 'f0', 0) : 0;
  const [timeH, specH] = splitHeights(canvasHeight);

  const data = useMemo(() => {
    const T = pulse === 'gaussian' ? 4 * w : pulse === 'exponential' ? 6 * w : Math.max(1.2 * w, 0.6);
    const t0 = pulse === 'exponential' ? -0.2 * T : -T;
    const time: number[] = [];
    for (let i = 0; i <= 800; i++) {
      const t = t0 + ((T - t0) * i) / 800;
      time.push(t, pulseValue(pulse, w, f0, t));
    }
    const F = spectrumSpan(pulse, w, f0);
    const exact: number[] = [];
    let peak = 0;
    for (let i = 0; i <= 800; i++) {
      const f = -F + (2 * F * i) / 800;
      const m = magnitude(transformExact(pulse, w, f0, f));
      peak = Math.max(peak, m);
      exact.push(f, m);
    }
    const numeric: number[] = [];
    let gap = 0;
    for (let i = 0; i <= 240; i++) {
      const f = -F + (2 * F * i) / 240;
      const m = magnitude(transformNumeric(pulse, w, f0, f));
      gap = Math.max(gap, Math.abs(m - magnitude(transformExact(pulse, w, f0, f))));
      numeric.push(f, m);
    }
    const width = halfPeakWidth(pulse, w, f0);
    return { T, t0, F, time, exact, numeric, peak, gap, width, zero: firstSpectralZero(pulse, w, f0), area: pulseArea(pulse, w, f0) };
  }, [pulse, w, f0]);

  const timeView: Viewport = { xMin: data.t0, xMax: data.T, yMin: pulse === 'tone-burst' ? -1.25 : -0.15, yMax: 1.25 };
  const [specView, setSpecView, resetSpec] = useFollowViewport({ xMin: -data.F, xMax: data.F, yMin: -0.06 * data.peak, yMax: 1.15 * data.peak });

  const timeLayers = useMemo<PlotLayer[]>(() => [{ kind: 'line', points: data.time, tone: 'text', width: 2 }], [data]);
  const specLayers = useMemo<PlotLayer[]>(() => {
    const out: PlotLayer[] = [
      { kind: 'line', points: data.exact, tone: 'secondary', width: 1.25, dashed: true },
      { kind: 'line', points: data.numeric, tone: 'accent', width: 2.25 },
      { kind: 'dots', points: [0, Math.abs(data.area)], tone: 'text', radius: 4.5 },
    ];
    if (data.zero != null) out.push({ kind: 'dots', points: [data.zero, 0], tone: 'warning', radius: 4 });
    return out;
  }, [data]);

  const spectrum = (
    <PlotCanvas
      viewport={specView}
      onViewportChange={compact ? undefined : setSpecView}
      onResetView={resetSpec}
      height={compact ? compactHeight : specH}
      layers={specLayers}
      xLabel="f (Hz)"
      yLabel="|X(f)|"
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={hidden ? 'Spectrum, hidden' : `Magnitude spectrum of the ${pulse} pulse`}
    />
  );
  const canvas = compact ? (
    spectrum
  ) : (
    <View style={{ gap: space[3] }}>
      <PlotCanvas viewport={timeView} height={timeH} layers={timeLayers} xLabel="t (s)" yLabel="x(t)" accessibilityLabel={`The ${pulse} pulse in time, width ${fmt(w, 3)} seconds`} />
      {spectrum}
      {!hidden ? (
        <Text variant="caption" tone="muted">
          Solid: |X(f)| by numerical integration. Dashed: the closed form. The dot at f = 0 is the area under x(t).
        </Text>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Pulse">
        <SegmentedControl accessibilityLabel="Pulse" value={pulse} onChange={(p) => onChange({ ...viz, params: { pulse: p } })} options={PULSE_OPTIONS} />
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} only={pulse === 'tone-burst' ? ['w', 'f0'] : ['w']} />
      {!hidden ? (
        <PanelSection title="Spectrum">
          <Readout
            rows={[
              { label: 'X(0), the area', value: fmt(data.area), key: true },
              { label: 'Peak |X(f)|', value: fmt(data.peak) },
              { label: 'First zero', value: data.zero != null ? `${fmt(data.zero)} Hz` : 'none' },
              { label: 'Width above half peak (f ≥ 0)', value: `${fmt(data.width)} Hz` },
              { label: 'w × that width', value: fmt(w * data.width) },
              { label: 'Numerical vs exact, largest gap', value: fmt(data.gap, 2) },
            ]}
          />
          <Text variant="caption" tone="muted">
            Change w: the product w × width stays the same, so a shorter pulse needs a wider band.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Sampling and aliasing -------------------------------------------------------------------

export function SamplingExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<SamplingViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const f1 = variableValue(viz, 'f1', 1);
  const f2 = variableValue(viz, 'f2', 1);
  const a2 = variableValue(viz, 'a2', 0);
  const fs = variableValue(viz, 'fs', 10);
  const [timeH, specH] = splitHeights(canvasHeight);

  const data = useMemo(() => {
    const p = { f1, f2, a2 };
    const signal: number[] = [];
    for (let i = 0; i <= 1500; i++) {
      const t = i / 1500;
      signal.push(t, signalValue(p, t));
    }
    const s = sampleSignal(p, fs, 0, 1);
    const stems: number[] = [];
    const dots: number[] = [];
    s.t.forEach((t, i) => {
      stems.push(t, 0, t, s.x[i]!);
      dots.push(t, s.x[i]!);
    });
    const rebuilt = reconstruct(p, fs, 0, 1, 700);
    const bins = sampledSpectrum(p, fs);
    const binStems: number[] = [];
    for (const b of bins) if (b.amplitude > 1e-9) binStems.push(b.f, 0, b.f, b.amplitude);
    const tones: PlotLayer[] = [{ kind: 'line', points: [f1, 0, f1, 1], tone: 'secondary', width: 1.25, dashed: true }];
    if (a2 > 0) tones.push({ kind: 'line', points: [f2, 0, f2, a2], tone: 'secondary', width: 1.25, dashed: true });
    return { signal, stems, dots, rebuilt, binStems, tones, count: s.t.length };
  }, [f1, f2, a2, fs]);

  const alias1 = aliasFrequency(f1, fs);
  const alias2 = aliasFrequency(f2, fs);
  const amp = 1 + a2;
  const timeView: Viewport = { xMin: 0, xMax: 1, yMin: -1.25 * amp, yMax: 1.25 * amp };
  const fMax = Math.max(fs / 2, f1, a2 > 0 ? f2 : 0) * 1.08 + 0.5;
  const specView: Viewport = { xMin: 0, xMax: fMax, yMin: -0.06, yMax: 1.25 };

  const timeLayers = useMemo<PlotLayer[]>(
    () => [
      { kind: 'line', points: data.signal, tone: 'faint', width: 1.25 },
      { kind: 'segments', segments: data.stems, tone: 'muted', width: 1 },
      { kind: 'line', points: data.rebuilt, tone: 'accent', width: 2.25 },
      { kind: 'dots', points: data.dots, tone: 'text', radius: 3.5 },
    ],
    [data],
  );
  const specLayers = useMemo<PlotLayer[]>(() => {
    const out: PlotLayer[] = [
      { kind: 'line', points: [fs / 2, -1, fs / 2, 2], tone: 'warning', width: 1, dashed: true },
      { kind: 'label', x: fs / 2, y: 1.18, text: 'fs / 2', tone: 'warning' },
      ...data.tones,
      { kind: 'segments', segments: data.binStems, tone: 'accent', width: 3.5 },
    ];
    if (isAliased(f1, fs)) out.push({ kind: 'label', x: alias1, y: 1.05, text: `${fmt(f1, 3)} Hz shows at ${fmt(alias1, 3)}`, tone: 'accent' });
    return out;
  }, [data, fs, f1, alias1]);

  const timePlot = (
    <PlotCanvas
      viewport={timeView}
      height={compact ? compactHeight : timeH}
      layers={timeLayers}
      xLabel="t (s)"
      yLabel="x(t)"
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={hidden ? 'Sampled signal, hidden' : `Signal sampled at ${fmt(fs, 3)} hertz, ${data.count} samples in one second, with the reconstruction`}
    />
  );
  const canvas = compact ? (
    timePlot
  ) : (
    <View style={{ gap: space[3] }}>
      {timePlot}
      <PlotCanvas
        viewport={specView}
        height={specH}
        layers={specLayers}
        xLabel="f (Hz)"
        yLabel="amplitude"
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={hidden ? 'Spectrum, hidden' : `Spectrum of the samples: tone 1 appears at ${fmt(alias1, 3)} hertz`}
      />
      {!hidden ? (
        <Text variant="caption" tone="muted">
          Faint: the real signal. Dots: the samples. Solid: the band-limited signal the samples describe. Below, dashed lines mark the real tones and the bars the spectrum of the samples, which stops at fs / 2.
        </Text>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <VariablesPanel viz={viz} onChange={onChange} title="Tones and sampling" only={['f1', 'a2', 'f2', 'fs']} />
      {!hidden ? (
        <PanelSection title="What the samples show">
          <Readout
            rows={[
              { label: 'Nyquist frequency fs / 2', value: `${fmt(fs / 2)} Hz` },
              { label: 'Tone 1 appears at', value: `${fmt(alias1)} Hz`, key: true },
              ...(a2 > 0 ? [{ label: 'Tone 2 appears at', value: `${fmt(alias2)} Hz` }] : []),
              { label: 'Tone 1 aliased', value: isAliased(f1, fs) ? 'yes' : 'no' },
              { label: 'Samples per tone 1 cycle', value: f1 > 0 ? fmt(fs / f1, 3) : '-' },
            ]}
          />
          <Text variant="caption" tone="muted">
            A tone appears at its distance from the nearest multiple of fs. To keep it, sample faster than twice its frequency.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Taylor series -------------------------------------------------------------------------

const FN_OPTIONS: { value: TaylorFunction; label: string }[] = [
  { value: 'sin', label: 'sin' },
  { value: 'cos', label: 'cos' },
  { value: 'exp', label: 'exp' },
  { value: 'ln1p', label: 'ln(1+x)' },
  { value: 'geometric', label: '1/(1-x)' },
];

type Slider = [min: number, max: number, step: number, value: number];

/** Slider ranges and view for each function, kept inside its domain. */
const TAYLOR_PRESETS: Record<TaylorFunction, { a: Slider; x0: Slider; x: Range; y: Range }> = {
  sin: { a: [-3, 3, 0.1, 0], x0: [-6, 6, 0.1, 2], x: { min: -7, max: 7 }, y: { min: -3, max: 3 } },
  cos: { a: [-3, 3, 0.1, 0], x0: [-6, 6, 0.1, 2], x: { min: -7, max: 7 }, y: { min: -3, max: 3 } },
  exp: { a: [-2, 2, 0.1, 0], x0: [-4, 4, 0.1, 2], x: { min: -5, max: 4.5 }, y: { min: -2, max: 14 } },
  ln1p: { a: [-0.5, 2, 0.05, 0], x0: [-0.95, 4, 0.05, 0.5], x: { min: -1.2, max: 4.2 }, y: { min: -3, max: 2.5 } },
  geometric: { a: [-2, 0.5, 0.05, 0], x0: [-3, 0.95, 0.05, 0.5], x: { min: -3.5, max: 1 }, y: { min: -2, max: 8 } },
};

function slider(v: Variable, [min, max, step, value]: Slider): Variable {
  return { ...v, min, max, step, value };
}

export function TaylorExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<TaylorViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const fn = viz.params.fn;
  const n = Math.max(0, Math.round(variableValue(viz, 'n', 0)));
  const a = variableValue(viz, 'a', 0);
  const x0 = variableValue(viz, 'x0', 1);
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.x, viz.ranges.y);

  const switchFn = (next: TaylorFunction) => {
    const preset = TAYLOR_PRESETS[next];
    const variables = viz.variables.map((v) => (v.name === 'a' ? slider(v, preset.a) : v.name === 'x0' ? slider(v, preset.x0) : v));
    onChange({ ...viz, variables, ranges: { x: preset.x, y: preset.y }, params: { fn: next } });
    setViewport(viewportFromRanges(preset.x, preset.y));
  };

  const report = useMemo(() => taylorReport(fn, a, n, x0), [fn, a, n, x0]);

  const layers = useMemo<PlotLayer[]>(() => {
    const out: PlotLayer[] = [];
    const R = radiusOfConvergence(fn, a);
    if (Number.isFinite(R)) {
      const pad = (viewport.yMax - viewport.yMin) * 4;
      const lo = viewport.yMin - pad;
      const hi = viewport.yMax + pad;
      out.push({ kind: 'area', points: [a - R, lo, a + R, lo, a + R, hi, a - R, hi], tone: 'accent', opacity: 0.08 });
    }
    const f: number[] = [];
    const p: number[] = [];
    const samples = 700;
    for (let i = 0; i <= samples; i++) {
      const x = viewport.xMin + ((viewport.xMax - viewport.xMin) * i) / samples;
      f.push(x, taylorFunction(fn, x));
      p.push(x, taylorPolynomial(fn, a, n, x));
    }
    out.push({ kind: 'line', points: f, tone: 'secondary', width: 1.75, dashed: true });
    out.push({ kind: 'line', points: p, tone: 'accent', width: 2.25 });
    out.push({ kind: 'line', points: [x0, -1e6, x0, 1e6], tone: 'muted', width: 1 });
    out.push({ kind: 'dots', points: [a, taylorFunction(fn, a)], tone: 'secondary', radius: 4.5 });
    if (Number.isFinite(report.fx)) out.push({ kind: 'dots', points: [x0, report.fx], tone: 'text', radius: 4 });
    if (Number.isFinite(report.px)) out.push({ kind: 'dots', points: [x0, report.px], tone: 'accent', radius: 4.5 });
    return out;
  }, [fn, a, n, x0, viewport, report]);

  const canvas = (
    <View style={{ gap: space[3] }}>
      <PlotCanvas
        viewport={viewport}
        onViewportChange={compact ? undefined : setViewport}
        onResetView={resetView}
        height={compact ? compactHeight : canvasHeight}
        layers={layers}
        xLabel="x"
        yLabel="y"
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={hidden ? 'Taylor polynomial plot, hidden' : `${TAYLOR_LABELS[fn]} and its degree ${n} Taylor polynomial about ${fmt(a, 3)}`}
      />
      {!hidden && !compact ? (
        <Text variant="caption" tone="muted">
          Dashed: {TAYLOR_LABELS[fn]}. Solid: the degree-{n} polynomial about a = {fmt(a, 3)}.
          {Number.isFinite(report.radius) ? ' Shaded: where the series converges.' : ''} The vertical line is x0.
        </Text>
      ) : null}
    </View>
  );

  const radius = Number.isFinite(report.radius) ? fmt(report.radius) : 'infinite';
  const panel = (
    <>
      <PanelSection title="Function">
        <SegmentedControl accessibilityLabel="Function" value={fn} onChange={switchFn} options={FN_OPTIONS} />
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} />
      {!hidden ? (
        <PanelSection title={`Error at x0 = ${fmt(x0, 3)}`}>
          <Readout
            rows={[
              { label: `Pn(x0)`, value: fmt(report.px, 8) },
              { label: 'f(x0)', value: fmt(report.fx, 8) },
              { label: 'Actual error', value: fmt(report.error, 3), key: true },
              { label: 'Lagrange bound', value: fmt(report.bound, 3) },
              { label: 'Radius of convergence', value: radius },
              { label: 'x0 inside it', value: report.inside ? 'yes' : 'no' },
            ]}
          />
          <Text variant="caption" tone="muted">
            The bound is M |x0 - a|^(n+1) / (n+1)!, with M the largest |f^(n+1)| between a and x0. The actual error never exceeds it.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Convolution -----------------------------------------------------------------------------

const SHAPE_OPTIONS = SIGNAL_SHAPES.map((s) => ({ value: s, label: SHAPE_LABELS[s] }));

/** Sweeps the t0 slider across its range, so the flip-and-slide plays like an animation. */
function useSweep(viz: ConvolutionViz, onChange: (next: ConvolutionViz) => void) {
  const latest = useRef(viz);
  useEffect(() => {
    latest.current = viz;
  });
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const t0 = viz.variables.find((v) => v.name === 't0');

  const move = (delta: number) => {
    const cur = latest.current;
    const v = cur.variables.find((x) => x.name === 't0');
    if (!v) return;
    onChange(withVariable(cur, 't0', snapToStep(v, v.value + delta)));
  };

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const cur = latest.current;
      const v = cur.variables.find((x) => x.name === 't0');
      if (!v || v.value >= v.max) {
        setPlaying(false);
        return;
      }
      onChange(withVariable(cur, 't0', snapToStep(v, v.value + v.step)));
    }, 60 / speed);
    return () => clearInterval(id);
  }, [playing, speed, onChange]);

  return {
    playing,
    speed,
    setSpeed,
    toggle: () => {
      if (playing) return setPlaying(false);
      if (t0 && t0.value >= t0.max) onChange(withVariable(viz, 't0', t0.min));
      setPlaying(true);
    },
    stepForward: () => {
      setPlaying(false);
      move(0.25);
    },
    stepBack: () => {
      setPlaying(false);
      move(-0.25);
    },
    reset: () => {
      setPlaying(false);
      if (t0) onChange(withVariable(viz, 't0', t0.min));
    },
  };
}

export function ConvolutionExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<ConvolutionViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const wx = variableValue(viz, 'wx', 1);
  const wh = variableValue(viz, 'wh', 1);
  const t0 = variableValue(viz, 't0', 0);
  const t0Var = viz.variables.find((v) => v.name === 't0');
  const tMin = Math.min(-1, t0Var?.min ?? -1);
  const tMax = Math.max(6, t0Var?.max ?? 6);
  const [topH, bottomH] = splitHeights(canvasHeight);
  const sweep = useSweep(viz, onChange);

  const pair = useMemo<ConvolutionPair>(() => ({ x: viz.params.x, wx, h: viz.params.h, wh }), [viz.params.x, viz.params.h, wx, wh]);

  const curve = useMemo(() => {
    const y = convolveCurve(pair, tMin, tMax, 600);
    const exact: number[] = [];
    let hasExact = true;
    for (let i = 0; i <= 300 && hasExact; i++) {
      const t = tMin + ((tMax - tMin) * i) / 300;
      const e = convolutionExact(pair, t);
      if (e == null) hasExact = false;
      else exact.push(t, e);
    }
    return { y, exact: hasExact ? exact : null, peak: convolutionPeak(pair), length: convolutionLength(pair) };
  }, [pair, tMin, tMax]);

  const slide = useMemo(() => {
    const xs: number[] = [];
    const hs: number[] = [];
    const n = 700;
    for (let i = 0; i <= n; i++) {
      const tau = tMin + ((tMax - tMin) * i) / n;
      xs.push(tau, shapeValue(pair.x, pair.wx, tau));
      hs.push(tau, shapeValue(pair.h, pair.wh, t0 - tau));
    }
    // Product over the overlap, closed down to zero at both ends.
    const lo = Math.max(0, t0 - shapeLength(pair.h, pair.wh));
    const hi = Math.min(t0, shapeLength(pair.x, pair.wx));
    const area: number[] = [];
    if (hi > lo) {
      area.push(lo, 0);
      const m = 200;
      for (let i = 0; i <= m; i++) {
        const tau = lo + ((hi - lo) * i) / m;
        const s = Math.min(hi - 1e-9, Math.max(lo + 1e-9, tau));
        area.push(tau, shapeValue(pair.x, pair.wx, s) * shapeValue(pair.h, pair.wh, t0 - s));
      }
      area.push(hi, 0);
    }
    return { xs, hs, area, y0: convolveAt(pair, t0) };
  }, [pair, t0, tMin, tMax]);

  const progress = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i + 1 < curve.y.length; i += 2) {
      if (curve.y[i]! > t0) break;
      out.push(curve.y[i]!, curve.y[i + 1]!);
    }
    out.push(t0, slide.y0);
    return out;
  }, [curve, t0, slide.y0]);

  const yTop = Math.max(1.1 * curve.peak.value, 0.1);
  const topView: Viewport = { xMin: tMin, xMax: tMax, yMin: -0.15, yMax: 1.3 };
  const bottomView: Viewport = { xMin: tMin, xMax: tMax, yMin: -0.12 * yTop, yMax: 1.12 * yTop };

  const topLayers = useMemo<PlotLayer[]>(
    () => [
      { kind: 'area', points: slide.area, tone: 'accent', opacity: 0.28 },
      { kind: 'line', points: slide.xs, tone: 'text', width: 2 },
      { kind: 'line', points: slide.hs, tone: 'accent', width: 2, dashed: true },
      { kind: 'line', points: [t0, -1, t0, 2], tone: 'muted', width: 1 },
    ],
    [slide, t0],
  );
  const bottomLayers = useMemo<PlotLayer[]>(() => {
    const out: PlotLayer[] = [{ kind: 'line', points: curve.y, tone: 'faint', width: 1.25 }];
    if (curve.exact) out.push({ kind: 'line', points: curve.exact, tone: 'secondary', width: 1.25, dashed: true });
    out.push({ kind: 'line', points: progress, tone: 'accent', width: 2.5 });
    out.push({ kind: 'dots', points: [t0, slide.y0], tone: 'text', radius: 4.5 });
    out.push({ kind: 'label', x: t0, y: slide.y0, text: `y(${fmt(t0, 3)}) = ${fmt(slide.y0, 3)}`, tone: 'text' });
    return out;
  }, [curve, progress, t0, slide.y0]);

  const result = (
    <PlotCanvas
      viewport={bottomView}
      height={compact ? compactHeight : bottomH}
      layers={bottomLayers}
      xLabel="t (s)"
      yLabel="y(t)"
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={hidden ? 'Convolution result, hidden' : `y(t), the convolution; at t = ${fmt(t0, 3)} it is ${fmt(slide.y0, 3)}`}
    />
  );
  const canvas = compact ? (
    result
  ) : (
    <View style={{ gap: space[3] }}>
      <PlotCanvas
        viewport={topView}
        height={topH}
        layers={topLayers}
        xLabel="τ (s)"
        yLabel="x(τ), h(t0 - τ)"
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={hidden ? 'Flip and slide plot, hidden' : `x of tau and h flipped and slid to ${fmt(t0, 3)}; the shaded overlap has area ${fmt(slide.y0, 3)}`}
      />
      {result}
      <PlayerControls player={sweep} position={`t0 = ${fmt(t0, 3)} s`} progress={(t0 - tMin) / (tMax - tMin)} disabled={hidden} />
      {!hidden ? (
        <Text variant="caption" tone="muted">
          Top: x(τ) and h flipped and slid to t0 (dashed); the shaded area is y(t0). Bottom: y(t) so far{curve.exact ? ', with the closed form dashed' : ''}.
        </Text>
      ) : null}
    </View>
  );

  const setShape = (key: 'x' | 'h', s: ConvolutionViz['params']['x']) => onChange({ ...viz, params: { ...viz.params, [key]: s } });
  const panel = (
    <>
      <PanelSection title="x(t)">
        <SegmentedControl accessibilityLabel="Shape of x" value={viz.params.x} onChange={(s) => setShape('x', s)} options={SHAPE_OPTIONS} />
      </PanelSection>
      <PanelSection title="h(t)">
        <SegmentedControl accessibilityLabel="Shape of h" value={viz.params.h} onChange={(s) => setShape('h', s)} options={SHAPE_OPTIONS} />
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} title="Widths and slide" only={['wx', 'wh', 't0']} />
      {!hidden ? (
        <PanelSection title="Result">
          <Readout
            rows={[
              { label: 'y(t0)', value: fmt(slide.y0) },
              { label: 'Largest y', value: `${fmt(curve.peak.value)} at t = ${fmt(curve.peak.t, 3)} s`, key: true },
              { label: 'y lasts', value: viz.params.x === 'exp' || viz.params.h === 'exp' ? 'until the exponential dies away' : `${fmt(curve.length)} s (wx + wh)` },
            ]}
          />
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}
