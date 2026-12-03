import { Plus, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, IconButton, SegmentedControl, Text, TextField } from '@/components/ui';
import { space } from '@/theme/tokens';

import { checkEquivalence, derivative, describeEquivalence, parseExpression, simpson, type CompiledFn } from '../engines/expression';
import { formatNumber, MAX_SAMPLES, sampleFunction, sampleParametric, samplePolar } from '../engines/plot';
import { LIMITS, variableScope, type FunctionPlotViz, type ParametricPlotViz, type PolarPlotViz } from '../schema';
import { ExperimentFrame, PanelSection, Readout, useLabLayout } from '../ui/Panel';
import { PlotCanvas, type PlotLayer } from '../ui/PlotCanvas';
import { PlayerControls, useTimePlayer } from '../ui/Player';
import { ExpressionEditor, HIDDEN_TEXT, useAxisVariables, useViewport, VariablesPanel, type ExperimentProps } from './shared';

const CURVE_NAMES = ['f', 'g', 'h', 'k'];
const CURVE_TONES = ['accent', 'text', 'secondary', 'muted'] as const;

function compile(src: string, vars: readonly string[]): CompiledFn | null {
  const r = parseExpression(src, { variables: vars });
  return r.ok ? r.value.evaluate : null;
}

// ---- y = f(x) ---------------------------------------------------------------------------------

export function FunctionPlotExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<FunctionPlotViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.x, viz.ranges.y);
  const [showDerivative, setShowDerivative] = useState(false);
  const [probeX, setProbeX] = useState<number | null>(null);
  const [bounds, setBounds] = useState({ lo: '0', hi: '3.1416' });
  const [equivalence, setEquivalence] = useState<string | null>(null);
  // Remount editors when curves are added or removed so drafts stay aligned.
  const [editorKey, setEditorKey] = useState(0);

  const vars = useAxisVariables('x', viz);
  const scope = useMemo(() => variableScope(viz), [viz]);
  const fns = useMemo(() => viz.expressions.map((e) => compile(e, vars)), [viz.expressions, vars]);
  const f0 = fns[0];

  const layers = useMemo<PlotLayer[]>(() => {
    const out: PlotLayer[] = [];
    const n = Math.min(MAX_SAMPLES, viz.samples ?? 600);
    const h = viewport.yMax - viewport.yMin;
    fns.forEach((f, i) => {
      if (!f) return;
      out.push({ kind: 'line', points: sampleFunction(f, scope, 'x', viewport.xMin, viewport.xMax, n, h), tone: CURVE_TONES[i] ?? 'muted', width: i === 0 ? 2.5 : 1.75 });
    });
    if (showDerivative && f0) {
      const s: Record<string, number> = { ...scope };
      const fx = (x: number) => {
        s.x = x;
        return f0(s);
      };
      const d: CompiledFn = (sc) => derivative(fx, sc.x!);
      out.push({ kind: 'line', points: sampleFunction(d, {}, 'x', viewport.xMin, viewport.xMax, Math.min(n, 400), h), tone: 'secondary', width: 1.5, dashed: true });
    }
    if (probeX != null && f0) {
      const y = f0({ ...scope, x: probeX });
      if (Number.isFinite(y)) {
        out.push({ kind: 'dots', points: [probeX, y], tone: 'accent', radius: 5 });
        out.push({ kind: 'label', x: probeX, y, text: `(${formatNumber(probeX, 3)}, ${formatNumber(y, 3)})`, tone: 'text' });
      }
    }
    return out;
  }, [fns, f0, scope, viewport, viz.samples, showDerivative, probeX]);

  const fAt = (x: number) => (f0 ? f0({ ...scope, x }) : NaN);
  const lo = Number(bounds.lo);
  const hi = Number(bounds.hi);
  const area = f0 && Number.isFinite(lo) && Number.isFinite(hi) && bounds.lo.trim() && bounds.hi.trim() ? simpson(fAt, lo, hi, 256) : NaN;

  const canvas = (
    <PlotCanvas
      viewport={viewport}
      onViewportChange={compact ? undefined : setViewport}
      onResetView={resetView}
      height={compact ? compactHeight : canvasHeight}
      layers={layers}
      onTap={compact ? undefined : (x) => setProbeX(x)}
      xLabel={viz.labels?.x}
      yLabel={viz.labels?.y}
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={`Plot of ${viz.expressions.map((e, i) => `${CURVE_NAMES[i]}(x) = ${e}`).join(', ')}`}
    />
  );

  const setExpression = (i: number, s: string) => {
    const expressions = viz.expressions.slice();
    expressions[i] = s;
    onChange({ ...viz, expressions });
    setEquivalence(null);
  };

  const panel = (
    <>
      <PanelSection title="Curves" detail={`${viz.expressions.length} of ${LIMITS.functionCurves}`}>
        <View style={{ gap: space[3] }}>
          {viz.expressions.map((e, i) => (
            <View key={`${editorKey}-${i}`} style={styles.curveRow}>
              <View style={{ flex: 1 }}>
                <ExpressionEditor label={`${CURVE_NAMES[i]}(x) =`} value={e} variables={vars} onCommit={(s) => setExpression(i, s)} />
              </View>
              {viz.expressions.length > 1 ? (
                <IconButton
                  icon={X}
                  label={`Remove ${CURVE_NAMES[i]}`}
                  onPress={() => {
                    onChange({ ...viz, expressions: viz.expressions.filter((_, j) => j !== i) });
                    setEditorKey((k) => k + 1);
                    setEquivalence(null);
                  }}
                />
              ) : null}
            </View>
          ))}
          {viz.expressions.length < LIMITS.functionCurves ? (
            <Button
              label="Add curve"
              icon={Plus}
              size="sm"
              onPress={() => {
                onChange({ ...viz, expressions: [...viz.expressions, 'x'] });
                setEditorKey((k) => k + 1);
              }}
            />
          ) : null}
        </View>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} />
      {!hidden ? (
        <PanelSection title="Calculus on f">
          <SegmentedControl
            accessibilityLabel="Derivative overlay"
            value={showDerivative ? 'on' : 'off'}
            onChange={(v) => setShowDerivative(v === 'on')}
            options={[
              { value: 'off', label: 'f only' },
              { value: 'on', label: "Show f′ (numeric)" },
            ]}
          />
          <Text variant="caption" tone="muted">
            Tap the plot to inspect a point.
          </Text>
          {probeX != null ? (
            <Readout
              rows={[
                { label: 'x', value: formatNumber(probeX, 5) },
                { label: 'f(x)', value: formatNumber(fAt(probeX), 6), key: true },
                { label: "f′(x), numeric", value: formatNumber(derivative(fAt, probeX), 6) },
              ]}
            />
          ) : null}
          <View style={styles.bounds}>
            <TextField label="From" value={bounds.lo} onChangeText={(lo) => setBounds((b) => ({ ...b, lo }))} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} />
            <TextField label="To" value={bounds.hi} onChangeText={(hi) => setBounds((b) => ({ ...b, hi }))} keyboardType="numbers-and-punctuation" containerStyle={{ flex: 1 }} />
          </View>
          <Readout rows={[{ label: '∫ f dx, Simpson n = 256', value: formatNumber(area, 6) }]} />
        </PanelSection>
      ) : null}
      {viz.expressions.length >= 2 ? (
        <PanelSection title="Are f and g the same function?">
          <Button
            label="Check on 64 sample points"
            size="sm"
            onPress={() => {
              try {
                setEquivalence(describeEquivalence(checkEquivalence(viz.expressions[0]!, viz.expressions[1]!, { variables: vars })));
              } catch (e) {
                setEquivalence(e instanceof Error ? e.message : String(e));
              }
            }}
          />
          {equivalence ? (
            <Text variant="small" tone="secondary">
              {equivalence}
            </Text>
          ) : (
            <Text variant="caption" tone="muted">
              Samples x and every parameter at random (seeded) in [-10, 10]. Agreement is evidence, not a proof.
            </Text>
          )}
        </PanelSection>
      ) : null}
      {aside}
    </>
  );

  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Parametric ---------------------------------------------------------------------------------

export function ParametricExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<ParametricPlotViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.x, viz.ranges.y);
  const vars = useAxisVariables('t', viz);
  const scope = useMemo(() => variableScope(viz), [viz]);
  const span = viz.ranges.t.max - viz.ranges.t.min;
  const player = useTimePlayer(span, span / 6);

  const fx = useMemo(() => compile(viz.expressions.x, vars), [viz.expressions.x, vars]);
  const fy = useMemo(() => compile(viz.expressions.y, vars), [viz.expressions.y, vars]);
  const points = useMemo(
    () => (fx && fy ? sampleParametric(fx, fy, scope, 't', viz.ranges.t.min, viz.ranges.t.max, viz.samples ?? 800) : []),
    [fx, fy, scope, viz.ranges.t, viz.samples],
  );
  const tNow = viz.ranges.t.min + player.t;
  const layers = useMemo<PlotLayer[]>(() => {
    const out: PlotLayer[] = [{ kind: 'line', points, tone: 'accent', width: 2.25 }];
    if (fx && fy) {
      const s = { ...scope, t: tNow };
      out.push({ kind: 'dots', points: [fx(s), fy(s)], tone: 'text', radius: 5 });
    }
    return out;
  }, [points, fx, fy, scope, tNow]);

  const canvas = (
    <View style={{ gap: space[3] }}>
      <PlotCanvas
        viewport={viewport}
        onViewportChange={compact ? undefined : setViewport}
        onResetView={resetView}
        height={compact ? compactHeight : canvasHeight}
        layers={layers}
        equalAspect
        hidden={hidden}
        hiddenMessage={HIDDEN_TEXT}
        accessibilityLabel={`Parametric curve x = ${viz.expressions.x}, y = ${viz.expressions.y}`}
      />
      {!compact ? <PlayerControls player={player} position={`t = ${formatNumber(tNow, 3)}`} progress={player.t / span} /> : null}
    </View>
  );
  const panel = (
    <>
      <PanelSection title="Curve">
        <ExpressionEditor label="x(t) =" value={viz.expressions.x} variables={vars} onCommit={(x) => onChange({ ...viz, expressions: { ...viz.expressions, x } })} />
        <ExpressionEditor label="y(t) =" value={viz.expressions.y} variables={vars} onCommit={(y) => onChange({ ...viz, expressions: { ...viz.expressions, y } })} />
        <Text variant="caption" tone="muted">
          t from {formatNumber(viz.ranges.t.min)} to {formatNumber(viz.ranges.t.max)}. The dot follows t when you press play.
        </Text>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} />
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- Polar ----------------------------------------------------------------------------------------

export function PolarExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<PolarPlotViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.x, viz.ranges.y);
  const vars = useAxisVariables('theta', viz);
  const scope = useMemo(() => variableScope(viz), [viz]);
  const fr = useMemo(() => compile(viz.expressions.r, vars), [viz.expressions.r, vars]);
  const layers = useMemo<PlotLayer[]>(() => {
    if (!fr) return [];
    // Faint reference circles at r = 1 and r = 2 help read the radius.
    const ring = (r: number) => samplePolar(() => r, {}, 0, 2 * Math.PI, 120);
    return [
      { kind: 'line', points: ring(1), tone: 'faint', width: 1 },
      { kind: 'line', points: ring(2), tone: 'faint', width: 1 },
      { kind: 'line', points: samplePolar(fr, scope, viz.ranges.theta.min, viz.ranges.theta.max, viz.samples ?? 900), tone: 'accent', width: 2.25 },
    ];
  }, [fr, scope, viz.ranges.theta, viz.samples]);

  const canvas = (
    <PlotCanvas
      viewport={viewport}
      onViewportChange={compact ? undefined : setViewport}
      onResetView={resetView}
      height={compact ? compactHeight : canvasHeight}
      layers={layers}
      equalAspect
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={`Polar curve r = ${viz.expressions.r}`}
    />
  );
  const panel = (
    <>
      <PanelSection title="Curve">
        <ExpressionEditor label="r(θ) =" prefix="use theta or θ" value={viz.expressions.r} variables={vars} onCommit={(r) => onChange({ ...viz, expressions: { r } })} />
        <Text variant="caption" tone="muted">
          {'θ'} from {formatNumber(viz.ranges.theta.min)} to {formatNumber(viz.ranges.theta.max)}. Rings mark r = 1 and r = 2.
        </Text>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} />
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

const styles = StyleSheet.create({
  curveRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[1] },
  bounds: { flexDirection: 'row', gap: space[3] },
});
