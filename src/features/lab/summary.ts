import { classifyLinearSystem, eigenvalues2, FIXED_POINT_LABELS, type Mat2 } from './engines/linear';
import { simulateLru } from './engines/lru';
import { analyzeCircuit, analyzeMsd, DAMPING_LABELS, rlcOvershoot } from './engines/physics';
import { formatNumber } from './engines/plot';
import { ALGORITHM_LABELS, arrayTrace } from './engines/sorting';
import { runStructure, snapshotValues, STRUCTURE_LABELS } from './engines/structures';
import { variableValue, type Visualization } from './schema';

export type SummaryRow = { label: string; value: string };

const matrix = (v: Visualization): Mat2 => [variableValue(v, 'a'), variableValue(v, 'b'), variableValue(v, 'c'), variableValue(v, 'd')];

function complexText(re: number, im: number): string {
  return im === 0 ? formatNumber(re, 4) : `${formatNumber(re, 4)} ${im > 0 ? '+' : '-'} ${formatNumber(Math.abs(im), 4)}i`;
}

/**
 * Key settings and results of a visualisation as label/value rows, computed
 * by the engines. Used to compare two saved runs of the same kind.
 */
export function summarizeVisualization(viz: Visualization): SummaryRow[] {
  const rows: SummaryRow[] = viz.variables.map((v) => ({
    label: v.label ? `${v.name} (${v.label})` : v.name,
    value: `${formatNumber(v.value, 4)}${v.unit ? ` ${v.unit}` : ''}`,
  }));
  switch (viz.type) {
    case 'function-plot':
      viz.expressions.forEach((e, i) => rows.unshift({ label: `${'fghk'[i]}(x)`, value: e }));
      break;
    case 'parametric-plot':
      rows.unshift({ label: 'x(t)', value: viz.expressions.x }, { label: 'y(t)', value: viz.expressions.y });
      break;
    case 'polar-plot':
      rows.unshift({ label: 'r(θ)', value: viz.expressions.r });
      break;
    case 'vector-field':
      rows.unshift({ label: "x'", value: viz.expressions.dx }, { label: "y'", value: viz.expressions.dy });
      rows.push({ label: 'Trajectories', value: String(viz.initial.length) });
      break;
    case 'ode':
      rows.unshift({ label: "y'", value: viz.expressions.dy });
      rows.push({ label: 'RK4 step h', value: String(viz.params.h) }, { label: 'y0', value: formatNumber(viz.params.y0) });
      break;
    case 'phase-portrait': {
      const c = classifyLinearSystem(matrix(viz));
      const [l1, l2] = eigenvalues2(matrix(viz));
      rows.push(
        { label: 'Fixed point', value: `${FIXED_POINT_LABELS[c.type]}, ${c.stability}` },
        { label: 'Trace', value: formatNumber(c.trace, 4) },
        { label: 'Determinant', value: formatNumber(c.det, 4) },
        { label: 'Eigenvalues', value: `${complexText(l1.re, l1.im)}; ${complexText(l2.re, l2.im)}` },
      );
      break;
    }
    case 'matrix-2d': {
      const m = matrix(viz);
      const [l1, l2] = eigenvalues2(m);
      rows.push(
        { label: 'Determinant', value: formatNumber(m[0] * m[3] - m[1] * m[2], 4) },
        { label: 'Eigenvalues', value: `${complexText(l1.re, l1.im)}; ${complexText(l2.re, l2.im)}` },
      );
      break;
    }
    case 'mass-spring-damper': {
      const a = analyzeMsd({ m: variableValue(viz, 'm', 1), c: variableValue(viz, 'c'), k: variableValue(viz, 'k', 1) });
      rows.push(
        { label: 'Damping ratio', value: formatNumber(a.zeta, 4) },
        { label: 'Behaviour', value: DAMPING_LABELS[a.type] },
        { label: 'Natural frequency', value: `${formatNumber(a.wn, 4)} rad/s` },
      );
      break;
    }
    case 'rlc': {
      const p = { R: variableValue(viz, 'R', 1), L: variableValue(viz, 'L', 1), C: variableValue(viz, 'C', 1), V: variableValue(viz, 'V', 1) };
      const a = analyzeCircuit(viz.params.circuit, p);
      rows.unshift({ label: 'Circuit', value: viz.params.circuit.toUpperCase() });
      if (a.tau != null) rows.push({ label: 'Time constant', value: `${formatNumber(a.tau, 4)} ms` });
      else {
        rows.push(
          { label: 'Damping ratio', value: formatNumber(a.zeta!, 4) },
          { label: 'Behaviour', value: DAMPING_LABELS[a.type!] },
          { label: 'Overshoot', value: `${formatNumber(rlcOvershoot(p) * 100, 3)} %` },
        );
      }
      break;
    }
    case 'logic':
      rows.push({ label: 'Mode', value: viz.params.mode });
      if (viz.params.mode === 'truth-table') rows.push({ label: 'Expression', value: viz.params.expression });
      else if (viz.params.mode === 'counter') rows.push({ label: 'Counter', value: `${viz.params.bits} bits, ${viz.params.direction}, ${viz.params.pulses} pulses` });
      else rows.push({ label: 'Inputs', value: viz.params.inputs });
      break;
    case 'sorting': {
      const { algorithm, values, target } = viz.params;
      const t = arrayTrace(algorithm, values, target);
      rows.push(
        { label: 'Algorithm', value: ALGORITHM_LABELS[algorithm] },
        { label: 'Values', value: values.join(', ') },
        { label: algorithm.endsWith('search') ? 'Probes' : 'Comparisons', value: String(t.stats.comparisons) },
      );
      if (!algorithm.endsWith('search')) rows.push({ label: algorithm === 'merge' ? 'Writes' : 'Swaps', value: String(algorithm === 'merge' ? t.stats.writes : t.stats.swaps) });
      else rows.push({ label: 'Target', value: `${target}, ${t.foundAt! >= 0 ? `found at ${t.foundAt}` : 'not found'}` });
      break;
    }
    case 'data-structure': {
      const frames = runStructure(viz.params.structure, viz.params.operations);
      rows.push(
        { label: 'Structure', value: STRUCTURE_LABELS[viz.params.structure] },
        { label: 'Operations', value: String(viz.params.operations.length) },
        { label: 'Final contents', value: snapshotValues(frames.at(-1)!.snapshot).join(', ') || 'empty' },
      );
      break;
    }
    case 'lru': {
      const t = simulateLru(viz.params.capacity, viz.params.accesses);
      rows.push(
        { label: 'Capacity', value: String(viz.params.capacity) },
        { label: 'Accesses', value: viz.params.accesses.join(' ') },
        { label: 'Hits', value: String(t.hits) },
        { label: 'Misses', value: String(t.misses) },
        { label: 'Evictions', value: String(t.evictions) },
      );
      break;
    }
  }
  return rows;
}

/** Rows of two summaries aligned by label, flagging the ones that differ. */
export function compareSummaries(a: readonly SummaryRow[], b: readonly SummaryRow[]): { label: string; a: string; b: string; differs: boolean }[] {
  const labels = [...new Set([...a.map((r) => r.label), ...b.map((r) => r.label)])];
  return labels.map((label) => {
    const va = a.find((r) => r.label === label)?.value ?? '-';
    const vb = b.find((r) => r.label === label)?.value ?? '-';
    return { label, a: va, b: vb, differs: va !== vb };
  });
}
