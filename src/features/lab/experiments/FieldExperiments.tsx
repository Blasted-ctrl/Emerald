import { Eraser } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { Button, SegmentedControl, Text } from '@/components/ui';
import { space } from '@/theme/tokens';

import { parseExpression, type CompiledFn } from '../engines/expression';
import { classifyLinearSystem, eigen2, FIXED_POINT_LABELS, type Mat2 } from '../engines/linear';
import { solveOde, trajectory2d } from '../engines/ode';
import { formatNumber, sampleFunction, slopeField, vectorFieldArrows, type Viewport } from '../engines/plot';
import { LIMITS, variableScope, variableValue, type OdeViz, type PhasePortraitViz, type Point2, type VectorFieldViz } from '../schema';
import { ExperimentFrame, PanelSection, Readout, useLabLayout } from '../ui/Panel';
import { PlotCanvas, type PlotLayer } from '../ui/PlotCanvas';
import { ExpressionEditor, HIDDEN_TEXT, useAxisVariables, useViewport, VariablesPanel, type ExperimentProps } from './shared';

/** Arrow grid sized to the viewport so arrows stay roughly square on screen. */
function gridFor(v: Viewport): [number, number] {
  const w = v.xMax - v.xMin;
  const h = v.yMax - v.yMin;
  const cols = 21;
  return [cols, Math.max(6, Math.min(30, Math.round((cols * h) / w)))];
}

function boundFor(v: Viewport): number {
  return 10 * Math.max(Math.abs(v.xMin), Math.abs(v.xMax), Math.abs(v.yMin), Math.abs(v.yMax), 1);
}

function addInitial(list: readonly Point2[], p: Point2): Point2[] {
  return [...list, p].slice(-LIMITS.initialPoints);
}

// ---- General 2D field --------------------------------------------------------------------------

export function VectorFieldExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<VectorFieldViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.x, viz.ranges.y);
  const vars = useAxisVariables(['x', 'y'], viz);
  const scope = useMemo(() => variableScope(viz), [viz]);
  const fdx = useMemo(() => compileOrNull(viz.expressions.dx, vars), [viz.expressions.dx, vars]);
  const fdy = useMemo(() => compileOrNull(viz.expressions.dy, vars), [viz.expressions.dy, vars]);

  const field = useMemo(() => {
    if (!fdx || !fdy) return null;
    const s: Record<string, number> = { ...scope };
    return (x: number, y: number): [number, number] => {
      s.x = x;
      s.y = y;
      return [fdx(s), fdy(s)];
    };
  }, [fdx, fdy, scope]);

  const arrows = useMemo(() => (field ? vectorFieldArrows(field, viewport, ...gridFor(viewport)) : []), [field, viewport]);
  const bound = boundFor(viewport);
  const paths = useMemo(
    () => (field ? viz.initial.map((p) => trajectory2d(field, p[0], p[1], viz.params.tEnd, viz.params.h, bound)) : []),
    [field, viz.initial, viz.params, bound],
  );
  const layers = useMemo<PlotLayer[]>(
    () => [
      { kind: 'segments', segments: arrows, tone: 'muted', width: 1.1, arrows: true },
      ...paths.map((points): PlotLayer => ({ kind: 'line', points, tone: 'accent', width: 2 })),
      { kind: 'dots', points: viz.initial.flat(), tone: 'text', radius: 4 },
    ],
    [arrows, paths, viz.initial],
  );

  const canvas = (
    <PlotCanvas
      viewport={viewport}
      onViewportChange={compact ? undefined : setViewport}
      onResetView={resetView}
      height={compact ? compactHeight : canvasHeight}
      layers={layers}
      onTap={compact ? undefined : (x, y) => onChange({ ...viz, initial: addInitial(viz.initial, [x, y]) })}
      xLabel={viz.labels?.x}
      yLabel={viz.labels?.y}
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={`Vector field x' = ${viz.expressions.dx}, y' = ${viz.expressions.dy}, with ${viz.initial.length} trajectories`}
    />
  );
  const panel = (
    <>
      <PanelSection title="Field">
        <ExpressionEditor label="x′ =" value={viz.expressions.dx} variables={vars} onCommit={(dx) => onChange({ ...viz, expressions: { ...viz.expressions, dx } })} />
        <ExpressionEditor label="y′ =" value={viz.expressions.dy} variables={vars} onCommit={(dy) => onChange({ ...viz, expressions: { ...viz.expressions, dy } })} />
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} />
      <TrajectoryControls count={viz.initial.length} onClear={() => onChange({ ...viz, initial: [] })} />
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

function compileOrNull(src: string, vars: readonly string[]): CompiledFn | null {
  const r = parseExpression(src, { variables: vars });
  return r.ok ? r.value.evaluate : null;
}

function TrajectoryControls({ count, onClear }: { count: number; onClear: () => void }) {
  return (
    <PanelSection title="Trajectories" detail={`${count} of ${LIMITS.initialPoints}`}>
      <Text variant="caption" tone="muted">
        Tap the plot to start a trajectory there. The oldest is dropped after {LIMITS.initialPoints}.
      </Text>
      <Button label="Clear trajectories" icon={Eraser} size="sm" disabled={!count} onPress={onClear} />
    </PanelSection>
  );
}

// ---- Linear phase portrait ---------------------------------------------------------------------

function matrixOf(viz: PhasePortraitViz): Mat2 {
  return [variableValue(viz, 'a'), variableValue(viz, 'b'), variableValue(viz, 'c'), variableValue(viz, 'd')];
}

export function PhasePortraitExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<PhasePortraitViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.x, viz.ranges.y);
  const m = matrixOf(viz);
  const [a, b, c, d] = m;
  const field = useMemo(() => (x: number, y: number): [number, number] => [a * x + b * y, c * x + d * y], [a, b, c, d]);
  const cls = classifyLinearSystem(m);
  const eig = eigen2(m);
  const bound = boundFor(viewport);

  const layers = useMemo<PlotLayer[]>(() => {
    const out: PlotLayer[] = [{ kind: 'segments', segments: vectorFieldArrows(field, viewport, ...gridFor(viewport)), tone: 'muted', width: 1.1, arrows: true }];
    const e = eigen2([a, b, c, d]);
    const L = bound;
    const vecs = e.kind === 'real' ? e.vectors : e.kind === 'repeated' ? e.vectors : [];
    for (const v of vecs) out.push({ kind: 'line', points: [-L * v[0], -L * v[1], L * v[0], L * v[1]], tone: 'secondary', width: 1.25, dashed: true });
    for (const p of viz.initial) {
      // Forwards in time (solid) and backwards (thin) to show where it came from.
      out.push({ kind: 'line', points: trajectory2d(field, p[0], p[1], viz.params.tEnd, viz.params.h, bound), tone: 'accent', width: 2 });
      out.push({ kind: 'line', points: trajectory2d((x, y) => { const f = field(x, y); return [-f[0], -f[1]]; }, p[0], p[1], viz.params.tEnd, viz.params.h, bound), tone: 'faint', width: 1.5 });
    }
    out.push({ kind: 'dots', points: viz.initial.flat(), tone: 'text', radius: 4 });
    out.push({ kind: 'dots', points: [0, 0], tone: 'text', radius: 3 });
    return out;
  }, [field, viewport, a, b, c, d, bound, viz.initial, viz.params]);

  const eigText =
    eig.kind === 'real'
      ? `${formatNumber(eig.values[0], 4)}, ${formatNumber(eig.values[1], 4)}`
      : eig.kind === 'repeated'
        ? `${formatNumber(eig.value, 4)} (repeated)`
        : `${formatNumber(eig.value.re, 4)} ± ${formatNumber(eig.value.im, 4)}i`;

  const canvas = (
    <PlotCanvas
      viewport={viewport}
      onViewportChange={compact ? undefined : setViewport}
      onResetView={resetView}
      height={compact ? compactHeight : canvasHeight}
      layers={layers}
      equalAspect
      onTap={compact ? undefined : (x, y) => onChange({ ...viz, initial: addInitial(viz.initial, [x, y]) })}
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={hidden ? 'Phase portrait, hidden until a prediction is recorded' : `Phase portrait: ${FIXED_POINT_LABELS[cls.type]}, ${cls.stability}`}
    />
  );
  const panel = (
    <>
      <PanelSection title="System">
        <Text variant="mono" tone="secondary">
          {`x′ = ${formatNumber(a)} x + ${formatNumber(b)} y\ny′ = ${formatNumber(c)} x + ${formatNumber(d)} y`}
        </Text>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} title="Matrix entries" />
      {!hidden ? (
        <PanelSection title="Classification">
          <Readout
            rows={[
              { label: 'Fixed point', value: `${FIXED_POINT_LABELS[cls.type]}, ${cls.stability}`, key: true },
              { label: 'Trace', value: formatNumber(cls.trace, 4) },
              { label: 'Determinant', value: formatNumber(cls.det, 4) },
              { label: 'Trace² − 4 det', value: formatNumber(cls.discriminant, 4) },
              { label: 'Eigenvalues', value: eigText },
            ]}
          />
          <Text variant="caption" tone="muted">
            Dashed lines are real eigenvector directions; faint curves show each trajectory backwards in time.
          </Text>
        </PanelSection>
      ) : null}
      <TrajectoryControls count={viz.initial.length} onClear={() => onChange({ ...viz, initial: [] })} />
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}

// ---- First-order ODE -----------------------------------------------------------------------------

const STEP_OPTIONS = [0.5, 0.2, 0.1, 0.05, 0.01] as const;

export function OdeExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<OdeViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.t, viz.ranges.y);
  const [extra, setExtra] = useState<Point2[]>([]);
  const vars = useAxisVariables(['t', 'y'], viz);
  const exactVars = useAxisVariables('t', viz);
  const scope = useMemo(() => variableScope(viz), [viz]);
  const fdy = useMemo(() => compileOrNull(viz.expressions.dy, vars), [viz.expressions.dy, vars]);
  const fexact = useMemo(() => (viz.expressions.exact ? compileOrNull(viz.expressions.exact, exactVars) : null), [viz.expressions.exact, exactVars]);
  const tr = viz.ranges.t;
  const h = viz.params.h;

  const f = useMemo(() => {
    if (!fdy) return null;
    const s: Record<string, number> = { ...scope };
    return (t: number, y: number) => {
      s.t = t;
      s.y = y;
      return fdy(s);
    };
  }, [fdy, scope]);

  const solution = useMemo(() => {
    if (!f) return null;
    const bound = 1e6;
    return solveOde((t, y) => [f(t, y[0]!)], [viz.params.y0], tr.min, tr.max, h, { bound });
  }, [f, viz.params.y0, tr.min, tr.max, h]);

  const errorStats = useMemo(() => {
    if (!solution || !fexact) return null;
    let worst = 0;
    solution.t.forEach((t, i) => {
      const e = Math.abs(solution.y[i]![0]! - fexact({ ...scope, t }));
      if (Number.isFinite(e)) worst = Math.max(worst, e);
    });
    return { worst, last: solution.y.at(-1)![0]!, exactLast: fexact({ ...scope, t: solution.t.at(-1)! }) };
  }, [solution, fexact, scope]);

  const layers = useMemo<PlotLayer[]>(() => {
    if (!f || !solution) return [];
    const out: PlotLayer[] = [{ kind: 'segments', segments: slopeField(f, viewport, ...gridFor(viewport)), tone: 'faint', width: 1.25 }];
    if (fexact) {
      out.push({ kind: 'line', points: sampleFunction(fexact, scope, 't', viewport.xMin, viewport.xMax, 400, viewport.yMax - viewport.yMin), tone: 'secondary', width: 1.5, dashed: true });
    }
    for (const p of extra) {
      const fwd = solveOde((t, y) => [f(t, y[0]!)], [p[1]], p[0], tr.max, h, { bound: 1e6 });
      const back = solveOde((t, y) => [f(t, y[0]!)], [p[1]], p[0], tr.min, h, { bound: 1e6 });
      const pts: number[] = [];
      for (let i = back.t.length - 1; i >= 0; i--) pts.push(back.t[i]!, back.y[i]![0]!);
      for (let i = 1; i < fwd.t.length; i++) pts.push(fwd.t[i]!, fwd.y[i]![0]!);
      out.push({ kind: 'line', points: pts, tone: 'text', width: 1.5 });
    }
    const main: number[] = [];
    solution.t.forEach((t, i) => main.push(t, solution.y[i]![0]!));
    out.push({ kind: 'line', points: main, tone: 'accent', width: 2.25 });
    // Large steps: mark each RK4 step so the student sees where the solver looked.
    if (h >= 0.1) out.push({ kind: 'dots', points: main, tone: 'accent', radius: 2.5 });
    out.push({ kind: 'dots', points: extra.flat(), tone: 'text', radius: 4 });
    return out;
  }, [f, solution, viewport, fexact, scope, extra, tr.min, tr.max, h]);

  const canvas = (
    <PlotCanvas
      viewport={viewport}
      onViewportChange={compact ? undefined : setViewport}
      onResetView={resetView}
      height={compact ? compactHeight : canvasHeight}
      layers={layers}
      onTap={compact ? undefined : (t, y) => setExtra((e) => addInitial(e, [t, y]))}
      xLabel={viz.labels?.x ?? 't'}
      yLabel={viz.labels?.y ?? 'y'}
      hidden={hidden}
      hiddenMessage={HIDDEN_TEXT}
      accessibilityLabel={`Slope field and RK4 solution of y' = ${viz.expressions.dy}`}
    />
  );
  const panel = (
    <>
      <PanelSection title="Equation">
        <ExpressionEditor label="y′ =" value={viz.expressions.dy} variables={vars} onCommit={(dy) => onChange({ ...viz, expressions: { ...viz.expressions, dy } })} />
        <ExpressionEditor
          label="Closed form y(t) ="
          value={viz.expressions.exact ?? ''}
          variables={exactVars}
          onCommit={(exact) => onChange({ ...viz, expressions: { ...viz.expressions, exact } })}
        />
        <Text variant="caption" tone="muted">
          y({formatNumber(tr.min)}) = {formatNumber(viz.params.y0)}. The closed form is only compared, never trusted: it must start at the same value.
        </Text>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} />
      <PanelSection title="RK4 step h">
        <SegmentedControl
          accessibilityLabel="Step size"
          value={STEP_OPTIONS.includes(h as (typeof STEP_OPTIONS)[number]) ? h : 0.1}
          onChange={(nh) => onChange({ ...viz, params: { ...viz.params, h: nh } })}
          options={STEP_OPTIONS.map((s) => ({ value: s, label: String(s) }))}
        />
        {!hidden && solution ? (
          <Readout
            rows={[
              { label: `y(${formatNumber(solution.t.at(-1)!)}), RK4`, value: formatNumber(solution.y.at(-1)![0]!, 7), key: true },
              ...(errorStats
                ? [
                    { label: 'Closed form', value: formatNumber(errorStats.exactLast, 7) },
                    { label: 'Largest error', value: formatNumber(errorStats.worst, 3) },
                  ]
                : []),
              { label: 'Steps', value: String(solution.t.length - 1) },
            ]}
          />
        ) : null}
        {solution?.stopped ? (
          <Text variant="caption" tone="warning">
            The solution grew without bound and was stopped.
          </Text>
        ) : null}
      </PanelSection>
      <View style={{ gap: space[2] }}>
        <Text variant="caption" tone="muted">
          Tap the plot to draw the solution through that point.
        </Text>
        <Button label="Clear extra solutions" icon={Eraser} size="sm" disabled={!extra.length} onPress={() => setExtra([])} />
      </View>
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}
