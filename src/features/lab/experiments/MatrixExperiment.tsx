import { useMemo } from 'react';

import { Text } from '@/components/ui';

import { apply2, det2, eigen2, trace2, type Mat2 } from '../engines/linear';
import { formatNumber } from '../engines/plot';
import { variableValue, type Matrix2dViz } from '../schema';
import { ExperimentFrame, PanelSection, Readout, useLabLayout } from '../ui/Panel';
import { PlotCanvas, type PlotLayer } from '../ui/PlotCanvas';
import { HIDDEN_TEXT, useViewport, VariablesPanel, type ExperimentProps } from './shared';

const GRID = 6;

/** Grid lines x = k and y = k (k = -GRID..GRID) after the transformation, as one polyline list. */
function transformedGrid(m: Mat2): number[] {
  const out: number[] = [];
  for (let k = -GRID; k <= GRID; k++) {
    const a = apply2(m, [k, -GRID]);
    const b = apply2(m, [k, GRID]);
    const c = apply2(m, [-GRID, k]);
    const d = apply2(m, [GRID, k]);
    out.push(...a, ...b, ...c, ...d);
  }
  return out;
}

export function MatrixExperiment({ viz, onChange, hidden, aside, compact }: ExperimentProps<Matrix2dViz>) {
  const { canvasHeight, compactHeight } = useLabLayout();
  const [viewport, setViewport, resetView] = useViewport(viz.ranges.x, viz.ranges.y);
  const m: Mat2 = [variableValue(viz, 'a'), variableValue(viz, 'b'), variableValue(viz, 'c'), variableValue(viz, 'd')];
  const [a, b, c, d] = m;
  const det = det2(m);
  const eig = eigen2(m);

  const layers = useMemo<PlotLayer[]>(() => {
    const mm: Mat2 = [variableValue(viz, 'a'), variableValue(viz, 'b'), variableValue(viz, 'c'), variableValue(viz, 'd')];
    const [a, b, c, d] = mm;
    const square = [0, 0, ...apply2(mm, [1, 0]), ...apply2(mm, [1, 1]), ...apply2(mm, [0, 1]), 0, 0];
    const out: PlotLayer[] = [
      { kind: 'segments', segments: transformedGrid(mm), tone: 'faint', width: 1 },
      { kind: 'line', points: [0, 0, 1, 0, 1, 1, 0, 1, 0, 0], tone: 'muted', width: 1, dashed: true },
      { kind: 'line', points: square, tone: 'secondary', width: 1.5 },
      { kind: 'segments', segments: [0, 0, a, c], tone: 'accent', width: 2.5, arrows: true },
      { kind: 'segments', segments: [0, 0, b, d], tone: 'text', width: 2.5, arrows: true },
      { kind: 'label', x: a, y: c, text: 'Ae₁', tone: 'accent' },
      { kind: 'label', x: b, y: d, text: 'Ae₂', tone: 'text' },
    ];
    const e = eigen2(mm);
    if (e.kind !== 'complex') {
      const vals = e.kind === 'real' ? e.values : [e.value, e.value];
      e.vectors.forEach((v, i) => {
        out.push({ kind: 'line', points: [-20 * v[0], -20 * v[1], 20 * v[0], 20 * v[1]], tone: 'warning', width: 1.25, dashed: true });
        const lam = vals[i]!;
        // The eigenvector and its image lambda v, which stays on the same line.
        out.push({ kind: 'segments', segments: [0, 0, lam * v[0], lam * v[1]], tone: 'warning', width: 2, arrows: true });
        out.push({ kind: 'label', x: lam * v[0], y: lam * v[1], text: `λ = ${formatNumber(lam, 3)}`, tone: 'warning' });
      });
    }
    return out;
  }, [viz]);

  const eigText =
    eig.kind === 'real'
      ? `${formatNumber(eig.values[0], 4)}, ${formatNumber(eig.values[1], 4)}`
      : eig.kind === 'repeated'
        ? `${formatNumber(eig.value, 4)} (repeated${eig.vectors.length === 1 ? ', one direction' : ''})`
        : `${formatNumber(eig.value.re, 4)} ± ${formatNumber(eig.value.im, 4)}i`;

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
      accessibilityLabel={`Matrix [[${a}, ${b}], [${c}, ${d}]] applied to the plane; determinant ${formatNumber(det, 3)}`}
    />
  );
  const panel = (
    <>
      <PanelSection title="Matrix A">
        <Text variant="mono" tone="secondary">{`| ${formatNumber(a)}  ${formatNumber(b)} |\n| ${formatNumber(c)}  ${formatNumber(d)} |`}</Text>
      </PanelSection>
      <VariablesPanel viz={viz} onChange={onChange} title="Entries" />
      <PanelSection title="What A does">
        <Readout
          rows={[
            { label: 'Determinant (area scale)', value: formatNumber(det, 4), key: true },
            { label: 'Orientation', value: det < 0 ? 'Flipped' : det === 0 ? 'Collapsed to a line' : 'Kept' },
            { label: 'Trace', value: formatNumber(trace2(m), 4) },
            ...(hidden ? [] : [{ label: 'Eigenvalues', value: eigText }]),
          ]}
        />
        <Text variant="caption" tone="muted">
          The dashed square is the unit square; the solid one is its image. Ae₁ and Ae₂ are the columns of A. Dashed lines through the origin are eigenvector directions, which A only stretches.
        </Text>
      </PanelSection>
      {aside}
    </>
  );
  return <ExperimentFrame canvas={canvas} panel={panel} compact={compact} />;
}
