import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import {
  analyzeCircuit,
  analyzeMsd,
  circuitExact,
  circuitFinalValue,
  circuitWindow,
  DAMPING_LABELS,
  msdExact,
  rlcOvershoot,
  simulateCircuit,
  simulateMsd,
  type CircuitParams,
} from '../engines/physics';
import { formatNumber, yExtent, type Viewport } from '../engines/plot';
import { variableValue, type MassSpringDamperViz, type RlcViz } from '../schema';
import { ExperimentFrame, PanelSection, Readout, useLabLayout } from '../ui/Panel';
import { PlotCanvas, type PlotLayer } from '../ui/PlotCanvas';
import { PlayerControls, useTimePlayer } from '../ui/Player';
import { HIDDEN_TEXT, VariablesPanel, type ExperimentProps } from './shared';

/** Viewport that follows the data until the student pans or zooms. */
function useFollowViewport(auto: Viewport): [Viewport, (u: Viewport | ((v: Viewport) => Viewport)) => void, () => void] {
  const [manual, setManual] = useState<Viewport | null>(null);
  const viewport = manual ?? auto;
  const set = (u: Viewport | ((v: Viewport) => Viewport)) => setManual((m) => (typeof u === 'function' ? u(m ?? auto) : u));
  return [viewport, set, () => setManual(null)];
}

// ---- Mass-spring-damper --------------------------------------------------------------------------

const BOX = 44;

/** A wall, a zig-zag spring, a dashpot line and a block at position x (scaled by `amp`). */
function SpringView({ x, amp }: { x: number; amp: number }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const h = 96;
  const rest = w * 0.55;
  const reach = w * 0.3;
  const pos = rest + (amp > 0 ? Math.max(-1.2, Math.min(1.2, x / amp)) : 0) * reach;
  const path = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    const y = h / 2 - 10;
    b.moveTo(12, y).lineTo(28, y);
    const coils = 10;
    const end = Math.max(40, pos - BOX / 2);
    const step = (end - 40) / coils;
    for (let i = 0; i < coils; i++) b.lineTo(28 + step * (i + 0.5), y + (i % 2 ? 9 : -9));
    b.lineTo(end, y);
    // Dashpot underneath.
    const yd = h / 2 + 14;
    b.moveTo(12, yd).lineTo(end * 0.5, yd);
    b.moveTo(end * 0.5 - 6, yd - 8).lineTo(end * 0.5 - 6, yd + 8);
    b.moveTo(end * 0.5, yd - 10).lineTo(end * 0.5 + 18, yd - 10).moveTo(end * 0.5, yd + 10).lineTo(end * 0.5 + 18, yd + 10);
    b.moveTo(end * 0.5 + 18, yd - 10).lineTo(end * 0.5 + 18, yd + 10);
    b.moveTo(end * 0.5 - 6, yd).lineTo(end, yd);
    return b.build();
  }, [pos]);
  const wall = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    b.moveTo(12, 8).lineTo(12, h - 8);
    return b.build();
  }, []);
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      style={[styles.spring, { height: h, borderColor: colors.hairline, backgroundColor: colors.surface }]}
      accessible
      accessibilityLabel={`Mass at x = ${formatNumber(x, 3)} metres`}
    >
      {w > 0 ? (
        <>
          <Canvas style={StyleSheet.absoluteFill}>
            <Path path={wall} color={colors.textMuted} style="stroke" strokeWidth={3} />
            <Path path={path} color={colors.textSecondary} style="stroke" strokeWidth={1.75} strokeJoin="round" />
          </Canvas>
          <View style={[styles.rest, { left: rest, backgroundColor: colors.hairlineStrong }]} />
          <View style={[styles.box, { left: pos - BOX / 2, top: h / 2 - BOX / 2, backgroundColor: colors.primary }]} />
        </>
      ) : null}
    </View>
  );
}

export function MassSpringExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<MassSpringDamperViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const { tEnd, h } = viz.params;
  const player = useTimePlayer(tEnd, 2);

  const { a, sim, simPts, exactPts, worst, amp } = useMemo(() => {
    const p = {
      m: variableValue(viz, 'm', 1),
      c: variableValue(viz, 'c'),
      k: variableValue(viz, 'k', 1),
      x0: variableValue(viz, 'x0'),
      v0: variableValue(viz, 'v0'),
    };
    const sim = simulateMsd(p, viz.params.tEnd, viz.params.h);
    const s: number[] = [];
    const e: number[] = [];
    let err = 0;
    let peak = 0;
    const stride = Math.max(1, Math.floor(sim.t.length / 800));
    sim.t.forEach((t, i) => {
      const xe = msdExact(p, t);
      err = Math.max(err, Math.abs(sim.x[i]! - xe));
      peak = Math.max(peak, Math.abs(sim.x[i]!));
      if (i % stride === 0 || i === sim.t.length - 1) {
        s.push(t, sim.x[i]!);
        e.push(t, xe);
      }
    });
    return { a: analyzeMsd(p), sim, simPts: s, exactPts: e, worst: err, amp: peak };
  }, [viz]);

  const [lo, hi] = yExtent(simPts, [-1, 1]);
  const [viewport, setViewport, resetView] = useFollowViewport({ xMin: 0, xMax: tEnd, yMin: Math.min(lo, -0.1), yMax: Math.max(hi, 0.1) });
  const idx = Math.min(sim.t.length - 1, Math.round(player.t / h));
  const xNow = sim.x[idx] ?? 0;

  const layers = useMemo<PlotLayer[]>(
    () => [
      { kind: 'line', points: exactPts, tone: 'secondary', width: 1.25, dashed: true },
      { kind: 'line', points: simPts, tone: 'accent', width: 2.25 },
      { kind: 'line', points: [player.t, -1e6, player.t, 1e6], tone: 'muted', width: 1 },
      { kind: 'dots', points: [player.t, xNow], tone: 'text', radius: 4.5 },
    ],
    [exactPts, simPts, player.t, xNow],
  );

  const canvas = (
    <View style={{ gap: space[3] }}>
      {!hidden && !compact ? <SpringView x={xNow} amp={amp} /> : null}
      <PlotCanvas
        viewport={viewport}
        onViewportChange={compact ? undefined : setViewport}
        onResetView={resetView}
        height={compact ? compactHeight : Math.max(240, canvasHeight - 180)}
        layers={layers}
        xLabel="t (s)"
        yLabel="x (m)"
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={hidden ? 'Displacement plot, hidden' : `Displacement over ${tEnd} seconds, ${DAMPING_LABELS[a.type].toLowerCase()}`}
      />
      {!compact ? (
        <PlayerControls
          player={player}
          position={`t = ${player.t.toFixed(2)} s${player.stepped ? ', stepped' : ''}`}
          progress={player.t / tEnd}
          disabled={hidden}
        />
      ) : null}
    </View>
  );

  const panel = (
    <>
      <VariablesPanel viz={viz} onChange={onChange} />
      {!hidden ? (
        <PanelSection title="Analysis">
          <Readout
            rows={[
              { label: 'Damping ratio ζ', value: formatNumber(a.zeta, 4), key: true },
              { label: 'Behaviour', value: DAMPING_LABELS[a.type] },
              { label: 'Natural frequency ωn', value: `${formatNumber(a.wn, 4)} rad/s` },
              { label: 'Damped frequency ωd', value: a.wd != null ? `${formatNumber(a.wd, 4)} rad/s` : 'none' },
              { label: 'Critical damping c', value: `${formatNumber(a.cCritical, 4)} N s/m` },
              { label: 'RK4 vs exact, largest gap', value: `${formatNumber(worst, 2)} m` },
            ]}
          />
          <Text variant="caption" tone="muted">
            Solid: RK4 with h = {h} s. Dashed: the closed-form solution.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- RC, RL and RLC ---------------------------------------------------------------------------------

const QUANTITY: Record<RlcViz['params']['circuit'], { name: string; unit: string }> = {
  rc: { name: 'vC', unit: 'V' },
  rl: { name: 'i', unit: 'mA' },
  rlc: { name: 'vC', unit: 'V' },
};

export function CircuitExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<RlcViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const kind = viz.params.circuit;
  const q = QUANTITY[kind];

  const { p, a, T, final, worst, layers, lo, hi } = useMemo(() => {
    const p: CircuitParams = { R: variableValue(viz, 'R', 1), L: variableValue(viz, 'L', 1), C: variableValue(viz, 'C', 1), V: variableValue(viz, 'V', 1) };
    const circuit = viz.params.circuit;
    const a = analyzeCircuit(circuit, p);
    const T = circuitWindow(circuit, p);
    const final = circuitFinalValue(circuit, p);
    const sim = simulateCircuit(circuit, p, T, T / 1500);
    const s: number[] = [];
    const e: number[] = [];
    let worst = 0;
    sim.t.forEach((t, i) => {
      const xe = circuitExact(circuit, p, t);
      worst = Math.max(worst, Math.abs(sim.y[i]! - xe));
      if (i % 2 === 0) {
        s.push(t, sim.y[i]!);
        e.push(t, xe);
      }
    });
    const layers: PlotLayer[] = [
      { kind: 'line', points: [0, final, T * 2, final], tone: 'muted', width: 1, dashed: true },
      { kind: 'line', points: e, tone: 'secondary', width: 1.25, dashed: true },
      { kind: 'line', points: s, tone: 'accent', width: 2.25 },
    ];
    if (a.tau != null) {
      const yt = circuitExact(circuit, p, a.tau);
      layers.push({ kind: 'line', points: [a.tau, 0, a.tau, yt], tone: 'muted', width: 1 });
      layers.push({ kind: 'dots', points: [a.tau, yt], tone: 'text', radius: 4.5 });
      layers.push({ kind: 'label', x: a.tau, y: yt, text: `t = τ: ${formatNumber((100 * yt) / final, 3)} %`, tone: 'text' });
    }
    const [lo, hi] = yExtent(s, [0, 1]);
    return { p, a, T, final, worst, layers, lo, hi };
  }, [viz]);

  const [viewport, setViewport, resetView] = useFollowViewport({ xMin: 0, xMax: T, yMin: Math.min(lo, -0.05 * final), yMax: Math.max(hi, final * 1.08) });

  const rows =
    kind === 'rlc'
      ? [
          { label: 'Damping ratio ζ', value: formatNumber(a.zeta!, 4), key: true },
          { label: 'Behaviour', value: DAMPING_LABELS[a.type!] },
          { label: 'Natural frequency ω0', value: `${formatNumber(a.w0! * 1000, 4)} rad/s` },
          { label: 'Overshoot', value: `${formatNumber(rlcOvershoot(p) * 100, 3)} %` },
        ]
      : [
          { label: 'Time constant τ', value: `${formatNumber(a.tau!, 4)} ms`, key: true },
          { label: `Final ${q.name}`, value: `${formatNumber(final, 4)} ${q.unit}` },
          { label: `${q.name} at t = τ`, value: `${formatNumber(circuitExact(kind, p, a.tau!), 4)} ${q.unit}` },
          { label: 'Within 1 % after', value: `${formatNumber(a.tau! * Math.log(100), 4)} ms` },
        ];

  const canvas = (
    <PlotCanvas
      viewport={viewport}
      onViewportChange={compact ? undefined : setViewport}
      onResetView={resetView}
      height={compact ? compactHeight : canvasHeight}
      layers={layers}
      xLabel="t (ms)"
      yLabel={`${q.name} (${q.unit})`}
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={hidden ? 'Step response, hidden' : `Step response of the ${kind.toUpperCase()} circuit`}
    />
  );
  const panel = (
    <>
      <VariablesPanel viz={viz} onChange={onChange} title="Components" />
      {!hidden ? (
        <PanelSection title="Response">
          <Readout rows={[...rows, { label: 'RK4 vs exact, largest gap', value: `${formatNumber(worst, 2)} ${q.unit}` }]} />
          <Text variant="caption" tone="muted">
            Solid: RK4. Dashed: the exact solution and the final value. Time in ms with kΩ, µF and H.
          </Text>
        </PanelSection>
      ) : null}
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

const styles = StyleSheet.create({
  spring: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, overflow: 'hidden' },
  rest: { position: 'absolute', top: 8, bottom: 8, width: 1 },
  box: { position: 'absolute', width: BOX, height: BOX, borderRadius: radius.xs },
});
