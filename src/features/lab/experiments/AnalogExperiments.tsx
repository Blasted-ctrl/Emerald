import { Canvas, Path, Skia, type SkPathBuilder } from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { SegmentedControl, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import {
  analyzeFilter,
  analyzeOpAmp,
  bodeSweep,
  bodeWindow,
  FILTER_LABELS,
  formatHz,
  isRlc,
  OP_AMP_LABELS,
  opAmpInput,
  opAmpOutput,
  opAmpUsesV2,
  opAmpVariables,
  response,
  toneWaveforms,
  type FilterParams,
  type OpAmpParams,
} from '../engines/analog';
import { formatNumber, yExtent, type Viewport } from '../engines/plot';
import { OP_AMP_CONFIGS, variableValue, type FilterKind, type FilterViz, type OpAmpConfig, type OpAmpViz } from '../schema';
import { ChoiceList, ExperimentFrame, PanelSection, Readout, useLabLayout } from '../ui/Panel';
import { PlotCanvas, type PlotLayer } from '../ui/PlotCanvas';
import { HIDDEN_TEXT, VariablesPanel, type ExperimentProps } from './shared';

/** Viewport that follows the data until the student pans or zooms. */
function useFollowViewport(auto: Viewport): [Viewport, (u: Viewport | ((v: Viewport) => Viewport)) => void, () => void] {
  const [manual, setManual] = useState<Viewport | null>(null);
  const viewport = manual ?? auto;
  const set = (u: Viewport | ((v: Viewport) => Viewport)) => setManual((m) => (typeof u === 'function' ? u(m ?? auto) : u));
  return [viewport, set, () => setManual(null)];
}

// ---- Schematics -----------------------------------------------------------------------------------
//
// Drawn in a fixed design space and scaled down to fit narrow screens. Lines
// are Skia paths; labels are native text so they use the app's fonts.

type Pt = readonly [number, number];
type Part = 'R' | 'C' | 'L';
type Prim =
  | { kind: 'wire'; points: Pt[] }
  | { kind: 'part'; part: Part; from: Pt; to: Pt }
  | { kind: 'ground'; at: Pt }
  | { kind: 'terminal'; at: Pt }
  | { kind: 'dot'; at: Pt }
  | { kind: 'opamp'; back: number; cy: number; flipped?: boolean };
type SchematicLabel = { x: number; y: number; text: string; align?: 'left' | 'center' | 'right'; strong?: boolean };
type Drawing = { width: number; height: number; prims: Prim[]; labels: SchematicLabel[] };

/** A resistor zig-zag, capacitor plates or inductor loops between two points, with lead wires. */
function drawPart(b: SkPathBuilder, part: Part, from: Pt, to: Pt, s: number) {
  const [x1, y1] = [from[0] * s, from[1] * s];
  const len = Math.hypot(to[0] * s - x1, to[1] * s - y1);
  if (len < 1) return;
  const dx = (to[0] * s - x1) / len;
  const dy = (to[1] * s - y1) / len;
  // Local frame: u along the part, v across it.
  const at = (u: number, v: number): [number, number] => [x1 + u * dx - v * dy, y1 + u * dy + v * dx];
  const move = (u: number, v: number) => b.moveTo(...at(u, v));
  const line = (u: number, v: number) => b.lineTo(...at(u, v));
  const half = 18 * s;
  const mid = len / 2;
  if (part === 'C') {
    const gap = 4 * s;
    move(0, 0);
    line(mid - gap, 0);
    move(mid - gap, -11 * s);
    line(mid - gap, 11 * s);
    move(mid + gap, -11 * s);
    line(mid + gap, 11 * s);
    move(mid + gap, 0);
    line(len, 0);
    return;
  }
  const u0 = mid - half;
  move(0, 0);
  line(u0, 0);
  if (part === 'R') {
    const zig = [3, 9, 15, 21, 27, 33];
    zig.forEach((u, i) => line(u0 + u * s, (i % 2 ? 6 : -6) * s));
    line(u0 + 36 * s, 0);
  } else {
    for (let i = 0; i < 4; i++) {
      const [cx, cy] = at(u0 + (9 * i + 4.5) * s, -14 * s);
      const [ex, ey] = at(u0 + 9 * (i + 1) * s, 0);
      b.quadTo(cx, cy, ex, ey);
    }
  }
  line(len, 0);
}

function buildDrawing(prims: readonly Prim[], s: number) {
  const stroke = Skia.PathBuilder.Make();
  const fill = Skia.PathBuilder.Make();
  for (const p of prims) {
    switch (p.kind) {
      case 'wire':
        p.points.forEach(([x, y], i) => (i ? stroke.lineTo(x * s, y * s) : stroke.moveTo(x * s, y * s)));
        break;
      case 'part':
        drawPart(stroke, p.part, p.from, p.to, s);
        break;
      case 'ground': {
        const [x, y] = [p.at[0] * s, p.at[1] * s];
        stroke.moveTo(x - 10 * s, y).lineTo(x + 10 * s, y);
        stroke.moveTo(x - 6 * s, y + 4 * s).lineTo(x + 6 * s, y + 4 * s);
        stroke.moveTo(x - 2 * s, y + 8 * s).lineTo(x + 2 * s, y + 8 * s);
        break;
      }
      case 'terminal':
        stroke.addCircle(p.at[0] * s, p.at[1] * s, 3 * s);
        break;
      case 'dot':
        fill.addCircle(p.at[0] * s, p.at[1] * s, 2.5 * s);
        break;
      case 'opamp': {
        const x = p.back * s;
        const y = p.cy * s;
        stroke.moveTo(x, y - 36 * s).lineTo(x, y + 36 * s).lineTo(x + 60 * s, y).close();
        break;
      }
    }
  }
  return { stroke: stroke.build(), fill: fill.build() };
}

const LABEL_W = 110;

function Schematic({ drawing, accessibilityLabel }: { drawing: Drawing; accessibilityLabel: string }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const s = w > 0 ? Math.min(1.25, w / drawing.width) : 0;
  const paths = useMemo(() => (s > 0 ? buildDrawing(drawing.prims, s) : null), [drawing, s]);
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width - space[3] * 2)}
      style={[styles.schematic, { borderColor: colors.hairline, backgroundColor: colors.surface }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      {paths ? (
        <View style={{ width: drawing.width * s, height: drawing.height * s, alignSelf: 'center' }}>
          <Canvas style={StyleSheet.absoluteFill}>
            <Path path={paths.stroke} color={colors.textSecondary} style="stroke" strokeWidth={1.5} strokeJoin="round" strokeCap="round" />
            <Path path={paths.fill} color={colors.textSecondary} style="fill" />
          </Canvas>
          {drawing.labels.map((l, i) => {
            const align = l.align ?? 'center';
            const left = l.x * s - (align === 'center' ? LABEL_W / 2 : align === 'right' ? LABEL_W : 0);
            return (
              <Text
                key={i}
                variant="mono"
                tone={l.strong ? 'primary' : 'secondary'}
                numberOfLines={1}
                style={[styles.schematicLabel, { left, top: l.y * s - 7, textAlign: align }]}
              >
                {l.text}
              </Text>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const kOhm = (v: number) => `${formatNumber(v, 3)} kΩ`;

/** Op-amp schematics. The triangle's back is at x = 180, inputs at y = 65 (top) and 105 (bottom). */
function opAmpDrawing(config: OpAmpConfig, p: OpAmpParams): Drawing {
  const prims: Prim[] = [];
  const labels: SchematicLabel[] = [];
  const top = 65;
  const bottom = 105;
  // Output and the op amp itself.
  prims.push({ kind: 'opamp', back: 180, cy: 85 }, { kind: 'wire', points: [[240, 85], [312, 85]] }, { kind: 'terminal', at: [315, 85] });
  labels.push({ x: 188, y: top, text: '−', align: 'left', strong: true }, { x: 188, y: bottom, text: '+', align: 'left', strong: true }, { x: 315, y: 101, text: 'vout' });
  const feedback = (part: 'R' | 'wire') => {
    prims.push({ kind: 'wire', points: [[130, top], [130, 22]] });
    if (part === 'R') {
      prims.push({ kind: 'part', part: 'R', from: [130, 22], to: [275, 22] });
      labels.push({ x: 202, y: 7, text: `Rf ${kOhm(p.Rf)}` });
    } else prims.push({ kind: 'wire', points: [[130, 22], [275, 22]] });
    prims.push({ kind: 'wire', points: [[275, 22], [275, 85]] }, { kind: 'dot', at: [275, 85] }, { kind: 'dot', at: [130, top] });
  };
  const source = (y: number, name: string) => {
    prims.push({ kind: 'terminal', at: [40, y] });
    labels.push({ x: 33, y, text: name, align: 'right' });
  };
  const groundPlus = () => prims.push({ kind: 'wire', points: [[180, bottom], [160, bottom], [160, 128]] }, { kind: 'ground', at: [160, 128] });

  switch (config) {
    case 'inverting':
      source(top, 'vin');
      prims.push({ kind: 'part', part: 'R', from: [43, top], to: [120, top] }, { kind: 'wire', points: [[120, top], [180, top]] });
      labels.push({ x: 82, y: top - 20, text: `Rin ${kOhm(p.Rin)}` });
      feedback('R');
      groundPlus();
      break;
    case 'non-inverting':
      source(bottom, 'vin');
      prims.push({ kind: 'wire', points: [[43, bottom], [180, bottom]] });
      // The ground leg runs left from the inverting node.
      prims.push({ kind: 'wire', points: [[180, top], [130, top]] }, { kind: 'part', part: 'R', from: [130, top], to: [62, top] });
      prims.push({ kind: 'wire', points: [[62, top], [62, 76]] }, { kind: 'ground', at: [62, 76] });
      labels.push({ x: 96, y: top - 20, text: `Rin ${kOhm(p.Rin)}` });
      feedback('R');
      break;
    case 'follower':
      source(bottom, 'vin');
      prims.push({ kind: 'wire', points: [[43, bottom], [180, bottom]] }, { kind: 'wire', points: [[180, top], [130, top]] });
      feedback('wire');
      break;
    case 'summing':
      source(45, 'vin');
      source(top + 20, 'v2');
      prims.push({ kind: 'part', part: 'R', from: [43, 45], to: [110, 45] }, { kind: 'wire', points: [[110, 45], [130, 45]] });
      prims.push({ kind: 'part', part: 'R', from: [43, top + 20], to: [110, top + 20] }, { kind: 'wire', points: [[110, top + 20], [130, top + 20], [130, 45]] });
      prims.push({ kind: 'wire', points: [[130, top], [180, top]] });
      labels.push({ x: 76, y: 27, text: `Rin ${kOhm(p.Rin)}` }, { x: 76, y: top + 38, text: `Rin ${kOhm(p.Rin)}` });
      feedback('R');
      groundPlus();
      break;
    case 'difference':
      source(top, 'vin');
      source(bottom, 'v2');
      prims.push({ kind: 'part', part: 'R', from: [43, top], to: [120, top] }, { kind: 'wire', points: [[120, top], [180, top]] });
      prims.push({ kind: 'part', part: 'R', from: [43, bottom], to: [120, bottom] }, { kind: 'wire', points: [[120, bottom], [180, bottom]] });
      prims.push({ kind: 'dot', at: [150, bottom] }, { kind: 'part', part: 'R', from: [150, bottom], to: [150, 152] }, { kind: 'ground', at: [150, 152] });
      labels.push({ x: 82, y: top - 20, text: `Rin ${kOhm(p.Rin)}` }, { x: 82, y: bottom + 20, text: `Rin ${kOhm(p.Rin)}` }, { x: 160, y: 130, text: `Rf ${kOhm(p.Rf)}`, align: 'left' });
      feedback('R');
      break;
  }
  return { width: 340, height: config === 'difference' ? 168 : 145, prims, labels };
}

/** A two-port: series parts on the top rail, a shunt branch to the bottom rail, vout across the branch. */
const FILTER_PARTS: Record<FilterKind, { series: Part[]; shunt: Part[] }> = {
  'rc-low': { series: ['R'], shunt: ['C'] },
  'rc-high': { series: ['C'], shunt: ['R'] },
  'rlc-low': { series: ['R', 'L'], shunt: ['C'] },
  'rlc-high': { series: ['R', 'C'], shunt: ['L'] },
  'rlc-band': { series: ['L', 'C'], shunt: ['R'] },
  'rlc-notch': { series: ['R'], shunt: ['L', 'C'] },
};

function filterDrawing(kind: FilterKind, p: FilterParams): Drawing {
  const { series, shunt } = FILTER_PARTS[kind];
  const top = 34;
  const bottom = 124;
  const branch = 220;
  const value = (part: Part) => (part === 'R' ? `R ${kOhm(p.R)}` : part === 'C' ? `C ${formatNumber(p.C, 3)} nF` : `L ${formatNumber(p.L, 3)} mH`);
  const prims: Prim[] = [
    { kind: 'terminal', at: [30, top] },
    { kind: 'terminal', at: [30, bottom] },
    { kind: 'wire', points: [[33, bottom], [307, bottom]] },
    { kind: 'wire', points: [[branch, top], [307, top]] },
    { kind: 'terminal', at: [310, top] },
    { kind: 'terminal', at: [310, bottom] },
    { kind: 'dot', at: [branch, top] },
    { kind: 'dot', at: [branch, bottom] },
  ];
  const labels: SchematicLabel[] = [
    { x: 24, y: (top + bottom) / 2, text: 'vin', align: 'right' },
    { x: 316, y: (top + bottom) / 2, text: 'vout', align: 'left' },
  ];
  const span = (branch - 33) / series.length;
  series.forEach((part, i) => {
    const x0 = 33 + i * span;
    prims.push({ kind: 'part', part, from: [x0, top], to: [x0 + span, top] });
    labels.push({ x: x0 + span / 2, y: top - 22, text: value(part) });
  });
  const drop = (bottom - top) / shunt.length;
  shunt.forEach((part, i) => {
    const y0 = top + i * drop;
    prims.push({ kind: 'part', part, from: [branch, y0], to: [branch, y0 + drop] });
    labels.push({ x: branch + 16, y: y0 + drop / 2, text: value(part), align: 'left' });
  });
  return { width: 350, height: bottom + 12, prims, labels };
}

// ---- Op amps ------------------------------------------------------------------------------------

const SHORT_CONFIG: Record<OpAmpConfig, string> = {
  inverting: 'Inverting: vout = −(Rf/Rin) vin',
  'non-inverting': 'Non-inverting: vout = (1 + Rf/Rin) vin',
  follower: 'Voltage follower: vout = vin',
  summing: 'Summing: vout = −(Rf/Rin)(vin + v2)',
  difference: 'Difference: vout = (Rf/Rin)(v2 − vin)',
};

const pct = (v: number) => `${formatNumber(v, 3)} %`;
const volts = (v: number) => `${formatNumber(v, 4)} V`;

function opAmpParamsOf(viz: OpAmpViz): OpAmpParams {
  return {
    Rin: variableValue(viz, 'Rin', 10),
    Rf: variableValue(viz, 'Rf', 10),
    vin: variableValue(viz, 'vin', 1),
    v2: variableValue(viz, 'v2'),
    vsat: variableValue(viz, 'vsat', 12),
    logA: variableValue(viz, 'logA', 5),
  };
}

export function OpAmpExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<OpAmpViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const config = viz.params.config;
  const p = useMemo(() => opAmpParamsOf(viz), [viz]);
  const a = analyzeOpAmp(config, p);
  const usesV2 = opAmpUsesV2(config);

  const layers = useMemo<PlotLayer[]>(() => {
    const n = 400;
    const vin: number[] = [];
    const vout: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (2 * i) / n;
      vin.push(t, opAmpInput(p, t));
      vout.push(t, opAmpOutput(config, p, t));
    }
    const out: PlotLayer[] = [
      { kind: 'line', points: [-10, p.vsat, 10, p.vsat], tone: 'faint', width: 1, dashed: true },
      { kind: 'line', points: [-10, -p.vsat, 10, -p.vsat], tone: 'faint', width: 1, dashed: true },
    ];
    if (usesV2) out.push({ kind: 'line', points: [-10, p.v2, 10, p.v2], tone: 'muted', width: 1.25, dashed: true });
    out.push({ kind: 'line', points: vin, tone: 'secondary', width: 1.5 }, { kind: 'line', points: vout, tone: 'accent', width: 2.25 });
    return out;
  }, [config, p, usesV2]);

  const ext = Math.max(a.peakOut, Math.abs(p.vin), usesV2 ? Math.abs(p.v2) : 0, 0.5) * 1.25;
  const [viewport, setViewport, resetView] = useFollowViewport({ xMin: 0, xMax: 2, yMin: -ext, yMax: ext });
  const drawing = useMemo(() => opAmpDrawing(config, p), [config, p]);

  const canvas = (
    <View style={{ gap: space[3] }}>
      {!compact ? <Schematic drawing={drawing} accessibilityLabel={`${OP_AMP_LABELS[config]} amplifier schematic`} /> : null}
      <PlotCanvas
        viewport={viewport}
        onViewportChange={compact ? undefined : setViewport}
        onResetView={resetView}
        height={compact ? compactHeight : Math.max(240, canvasHeight - 220)}
        layers={layers}
        xLabel="t (ms)"
        yLabel="V"
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={
          hidden
            ? 'Input and output voltages, hidden'
            : `Input and output over two periods of a 1 kHz sine. Peak output ${formatNumber(a.peakOut, 3)} volts${a.clips ? ', clipped at the rails' : ''}`
        }
      />
      {!compact && !hidden ? (
        <Text variant="caption" tone="muted">
          Thin: vin. Thick: vout.{usesV2 ? ' Dashed: v2.' : ''} Faint dashed: the rails at ±{formatNumber(p.vsat, 3)} V.
        </Text>
      ) : null}
    </View>
  );

  const panel = (
    <>
      <PanelSection title="Configuration">
        <ChoiceList
          accessibilityLabel="Amplifier configuration"
          options={OP_AMP_CONFIGS.map((c) => ({ value: c, label: OP_AMP_LABELS[c] }))}
          value={config}
          onChange={(c) => onChange({ ...viz, params: { config: c } })}
        />
        <Text variant="caption" tone="muted">
          {SHORT_CONFIG[config]}
        </Text>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} title="Circuit" only={opAmpVariables(config)} />
      {!hidden ? (
        <PanelSection title="Gain">
          <Readout
            rows={[
              { label: 'Ideal gain vout / vin', value: formatNumber(a.idealGain, 4) },
              { label: `Actual gain, A = ${formatNumber(a.A, 3)}`, value: formatNumber(a.actualGain, 6) },
              { label: 'Gain error', value: pct(a.gainErrorPct) },
              { label: 'Feedback fraction β', value: formatNumber(a.beta, 4) },
              ...(usesV2 ? [{ label: 'Output offset from v2', value: volts(a.dcActual) }] : []),
              { label: 'Peak output', value: volts(a.peakOut), key: true },
              { label: 'Clipping', value: a.clips ? `yes, at ±${formatNumber(p.vsat, 3)} V` : 'no' },
            ]}
          />
          <Text variant="caption" tone="muted">
            Gain error is −100 / (1 + Aβ) %: the loop gain Aβ decides how close the circuit gets to the ideal formula.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Filters ------------------------------------------------------------------------------------

const RC_KINDS: { value: FilterKind; label: string }[] = [
  { value: 'rc-low', label: 'Low-pass' },
  { value: 'rc-high', label: 'High-pass' },
];
const RLC_KINDS: { value: FilterKind; label: string }[] = [
  { value: 'rlc-low', label: 'Low' },
  { value: 'rlc-high', label: 'High' },
  { value: 'rlc-band', label: 'Band' },
  { value: 'rlc-notch', label: 'Notch' },
];

/** Vertical dashed marker at a log-frequency. */
const marker = (x: number): PlotLayer => ({ kind: 'line', points: [x, -1e4, x, 1e4], tone: 'muted', width: 1, dashed: true });

const logHz = (v: number) => formatHz(Math.pow(10, v));
const degrees = (v: number) => `${formatNumber(v, 3)}°`;
const decibels = (v: number) => `${formatNumber(v, 3)} dB`;

function filterParamsOf(viz: FilterViz): FilterParams {
  return { R: variableValue(viz, 'R', 1), C: variableValue(viz, 'C', 1), L: variableValue(viz, 'L', 1) };
}

export function FilterExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<FilterViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const kind = viz.params.kind;
  const rlc = isRlc(kind);
  const p = useMemo(() => filterParamsOf(viz), [viz]);
  const logf = variableValue(viz, 'logf', 3);
  const fTone = Math.pow(10, logf);
  const a = useMemo(() => analyzeFilter(kind, p), [kind, p]);
  const tone = response(kind, p, fTone);
  const win = bodeWindow(kind, p);
  const lc = Math.log10(a.fChar);
  const charName = rlc ? 'f0' : 'fc';

  // Auto views come from the sweep over the default window.
  const base = useMemo(() => bodeSweep(kind, p, win.min, win.max), [kind, p, win.min, win.max]);
  const autoMag = useMemo<Viewport>(() => {
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = 1; i < base.magnitude.length; i += 2) {
      hi = Math.max(hi, base.magnitude[i]!);
      lo = Math.min(lo, base.magnitude[i]!);
    }
    const top = Math.max(hi, 0) + 6;
    return { xMin: win.min, xMax: win.max, yMin: Math.max(lo, top - 106) - 4, yMax: top };
  }, [base, win.min, win.max]);
  const autoPhase = useMemo<Viewport>(() => {
    const [lo, hi] = yExtent(base.phase, [-90, 90]);
    return { xMin: win.min, xMax: win.max, yMin: Math.min(lo, -10), yMax: Math.max(hi, 10) };
  }, [base, win.min, win.max]);
  const [magView, setMagView, resetMag] = useFollowViewport(autoMag);
  const [phaseView, setPhaseView, resetPhase] = useFollowViewport(autoPhase);

  // Resample when the student pans or zooms past the default window.
  const lo = Math.max(Math.min(magView.xMin, phaseView.xMin), lc - 9);
  const hi = Math.min(Math.max(magView.xMax, phaseView.xMax), lc + 9);
  const sweep = useMemo(
    () => (lo === win.min && hi === win.max ? base : bodeSweep(kind, p, lo, hi)),
    [base, lo, hi, win.min, win.max, kind, p],
  );

  const magLayers = useMemo<PlotLayer[]>(() => {
    const layers: PlotLayer[] = [
      { kind: 'line', points: [lc - 20, -3.0103, lc + 20, -3.0103], tone: 'faint', width: 1, dashed: true },
      marker(lc),
      { kind: 'line', points: sweep.magnitude, tone: 'accent', width: 2.25 },
    ];
    if (a.halfPower) layers.push({ kind: 'dots', points: [Math.log10(a.halfPower[0]), -3.0103, Math.log10(a.halfPower[1]), -3.0103], tone: 'secondary', radius: 3.5 });
    const atChar = response(kind, p, a.fChar).db;
    layers.push(
      { kind: 'label', x: lc, y: Math.min(atChar, autoMag.yMax - 4), text: `${charName} ${formatHz(a.fChar)} Hz`, tone: 'secondary' },
      { kind: 'line', points: [logf, -1e4, logf, 1e4], tone: 'secondary', width: 1 },
      { kind: 'dots', points: [logf, tone.db], tone: 'text', radius: 4.5 },
    );
    return layers;
  }, [sweep, lc, a, kind, p, logf, tone.db, autoMag.yMax, charName]);
  const phaseLayers = useMemo<PlotLayer[]>(
    () => [
      marker(lc),
      { kind: 'line', points: sweep.phase, tone: 'accent', width: 2.25 },
      { kind: 'line', points: [logf, -1e4, logf, 1e4], tone: 'secondary', width: 1 },
      { kind: 'dots', points: [logf, tone.phaseDeg], tone: 'text', radius: 4.5 },
    ],
    [sweep, lc, logf, tone.phaseDeg],
  );
  const waves = useMemo(() => toneWaveforms(kind, p, fTone), [kind, p, fTone]);
  const toneExt = Math.max(1, tone.mag) * 1.15;
  const toneLayers = useMemo<PlotLayer[]>(
    () => [
      { kind: 'line', points: waves.input, tone: 'secondary', width: 1.5 },
      { kind: 'line', points: waves.output, tone: 'accent', width: 2.25 },
    ],
    [waves],
  );
  const drawing = useMemo(() => filterDrawing(kind, p), [kind, p]);

  const magHeight = compact ? compactHeight : Math.max(220, Math.round(canvasHeight * 0.5));
  const magnitudePlot = (
    <PlotCanvas
      viewport={magView}
      onViewportChange={compact ? undefined : setMagView}
      onResetView={resetMag}
      height={magHeight}
      layers={magLayers}
      xLabel="f (Hz)"
      yLabel="|H| (dB)"
      formatX={logHz}
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={
        hidden
          ? 'Bode magnitude plot, hidden'
          : `Bode magnitude of the ${FILTER_LABELS[kind]}. ${charName} ${formatHz(a.fChar)} hertz. At the test tone, ${formatNumber(tone.db, 3)} decibels`
      }
    />
  );

  const canvas = compact ? (
    magnitudePlot
  ) : (
    <View style={{ gap: space[3] }}>
      <Schematic drawing={drawing} accessibilityLabel={`${FILTER_LABELS[kind]} schematic`} />
      {magnitudePlot}
      <PlotCanvas
        viewport={phaseView}
        onViewportChange={setPhaseView}
        onResetView={resetPhase}
        height={Math.max(180, Math.round(canvasHeight * 0.36))}
        layers={phaseLayers}
        xLabel="f (Hz)"
        yLabel="phase (°)"
        formatX={logHz}
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={hidden ? 'Bode phase plot, hidden' : `Bode phase. At the test tone, ${formatNumber(tone.phaseDeg, 3)} degrees`}
      />
      <Text variant="label" tone="secondary">
        Test tone at {formatHz(fTone)} Hz, steady state
      </Text>
      <PlotCanvas
        viewport={{ xMin: 0, xMax: 2, yMin: -toneExt, yMax: toneExt }}
        height={180}
        layers={toneLayers}
        xLabel="t / T"
        yLabel="V"
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={
          hidden
            ? 'Test tone waveforms, hidden'
            : `A 1 volt sine at ${formatHz(fTone)} hertz comes out with amplitude ${formatNumber(tone.mag, 3)} volts, shifted ${formatNumber(tone.phaseDeg, 3)} degrees`
        }
      />
      {!hidden ? (
        <Text variant="caption" tone="muted">
          Bode plots: the exact |H(j2πf)| and its angle. Dashed: −3 dB and {charName}. Thin vertical line and dot: the test tone. Bottom: a 1 V input (thin) and
          the output (thick) over two periods.
        </Text>
      ) : null}
    </View>
  );

  const rows = rlc
    ? [
        { label: 'Resonance f0', value: `${formatHz(a.fChar)} Hz` },
        { label: 'Quality factor Q', value: formatNumber(a.Q!, 4) },
        { label: 'Damping ratio ζ', value: formatNumber(a.zeta!, 4) },
        ...(a.bandwidth != null ? [{ label: 'Bandwidth f0 / Q', value: `${formatHz(a.bandwidth)} Hz` }] : []),
        ...(a.halfPower ? [{ label: 'Half-power points', value: `${formatHz(a.halfPower[0])} – ${formatHz(a.halfPower[1])} Hz` }] : []),
        { label: 'Gain at f0', value: decibels(response(kind, p, a.fChar).db) },
        { label: 'Roll-off', value: kind === 'rlc-band' ? '20 dB/decade each side' : kind === 'rlc-notch' ? 'flat far from f0' : '40 dB/decade' },
      ]
    : [
        { label: 'Cutoff fc = 1/(2πRC)', value: `${formatHz(a.fChar)} Hz` },
        { label: 'Gain at fc', value: decibels(response(kind, p, a.fChar).db) },
        { label: 'Phase at fc', value: degrees(response(kind, p, a.fChar).phaseDeg) },
        { label: 'Roll-off', value: '20 dB/decade' },
      ];

  const panel = (
    <>
      <PanelSection title="Filter">
        <SegmentedControl
          accessibilityLabel="Filter type"
          value={kind}
          onChange={(k) => onChange({ ...viz, params: { kind: k } })}
          options={rlc ? RLC_KINDS : RC_KINDS}
        />
        <Text variant="caption" tone="muted">
          {FILTER_LABELS[kind]}: output across {FILTER_PARTS[kind].shunt.join(' and ')}.
        </Text>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} title="Components" only={rlc ? ['R', 'L', 'C'] : ['R', 'C']} />
      <VariablesPanel viz={viz} onChange={onChange} title={`Test tone: ${formatHz(fTone)} Hz`} only={['logf']} />
      {!hidden ? (
        <PanelSection title="Response">
          <Readout
            rows={[
              ...rows,
              { label: 'Gain at the test tone', value: decibels(tone.db), key: true },
              { label: '|H| at the test tone', value: formatNumber(tone.mag, 4) },
              { label: 'Phase at the test tone', value: degrees(tone.phaseDeg) },
            ]}
          />
          <Text variant="caption" tone="muted">
            Units: kΩ, nF{rlc ? ', mH' : ''}. A gain of −3 dB means half the power gets through.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

const styles = StyleSheet.create({
  schematic: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[3] },
  schematicLabel: { position: 'absolute', width: LABEL_W, fontSize: 11 },
});
