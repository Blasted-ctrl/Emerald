import { analyzeFilter, analyzeOpAmp, FILTER_LABELS, formatHz, OP_AMP_LABELS, response, type OpAmpParams } from './engines/analog';
import { simulateCache } from './engines/cache';
import { convolutionPeak } from './engines/convolution';
import { knapsackTable, lcsTable } from './engines/dp';
import { capturedPower, gibbsOvershoot, halfPeakWidth, HARMONIC_PATTERN_LABELS, harmonicPattern, pulseArea, wavePower } from './engines/fourier';
import { ALGORITHM_NAMES, runGraph } from './engines/graph';
import { runHash, SCHEME_LABELS } from './engines/hashing';
import { POLICY_LABELS, simulateHeap } from './engines/heap';
import { classifyLinearSystem, eigenvalues2, FIXED_POINT_LABELS, type Mat2 } from './engines/linear';
import { simulateLru } from './engines/lru';
import { simulatePaging } from './engines/paging';
import { analyzeCircuit, analyzeMsd, DAMPING_LABELS, rlcOvershoot } from './engines/physics';
import { simulatePipeline } from './engines/pipeline';
import { formatNumber } from './engines/plot';
import { runRecursion } from './engines/recursion';
import { aliasFrequency } from './engines/sampling';
import { ALGORITHM_LABELS, arrayTrace } from './engines/sorting';
import { runStructure, snapshotValues, STRUCTURE_LABELS } from './engines/structures';
import { TAYLOR_LABELS, taylorReport } from './engines/taylor';
import { variableValue, type Visualization } from './schema';

export type SummaryRow = { label: string; value: string };

const matrix = (v: Visualization): Mat2 => [variableValue(v, 'a'), variableValue(v, 'b'), variableValue(v, 'c'), variableValue(v, 'd')];

/** Op-amp slider values, with the defaults of the catalogue entry. */
export function opAmpParams(v: Visualization): OpAmpParams {
  return {
    Rin: variableValue(v, 'Rin', 10),
    Rf: variableValue(v, 'Rf', 10),
    vin: variableValue(v, 'vin', 1),
    v2: variableValue(v, 'v2'),
    vsat: variableValue(v, 'vsat', 12),
    logA: variableValue(v, 'logA', 5),
  };
}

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
    case 'fourier-series': {
      const N = Math.round(variableValue(viz, 'N', 1));
      const A = variableValue(viz, 'A', 1);
      const { wave } = viz.params;
      rows.unshift({ label: 'Wave', value: wave });
      rows.push(
        { label: 'Harmonics', value: HARMONIC_PATTERN_LABELS[harmonicPattern(wave)] },
        { label: 'Power captured', value: `${formatNumber((100 * capturedPower(wave, A, N)) / wavePower(wave, A), 4)} %` },
        { label: 'Overshoot', value: `${formatNumber(100 * gibbsOvershoot(wave, A, N), 3)} % of the jump` },
      );
      break;
    }
    case 'fourier-transform': {
      const { pulse } = viz.params;
      const w = variableValue(viz, 'w', 1);
      const f0 = pulse === 'tone-burst' ? variableValue(viz, 'f0') : 0;
      rows.unshift({ label: 'Pulse', value: pulse });
      rows.push(
        { label: 'X(0), the area', value: formatNumber(pulseArea(pulse, w, f0), 4) },
        { label: 'Width above half peak', value: `${formatNumber(halfPeakWidth(pulse, w, f0), 4)} Hz` },
      );
      break;
    }
    case 'sampling': {
      const fs = variableValue(viz, 'fs', 1);
      rows.push(
        { label: 'Nyquist frequency', value: `${formatNumber(fs / 2, 4)} Hz` },
        { label: 'Tone 1 appears at', value: `${formatNumber(aliasFrequency(variableValue(viz, 'f1'), fs), 4)} Hz` },
      );
      if (variableValue(viz, 'a2') > 0) rows.push({ label: 'Tone 2 appears at', value: `${formatNumber(aliasFrequency(variableValue(viz, 'f2'), fs), 4)} Hz` });
      break;
    }
    case 'taylor': {
      const r = taylorReport(viz.params.fn, variableValue(viz, 'a'), Math.round(variableValue(viz, 'n')), variableValue(viz, 'x0'));
      rows.unshift({ label: 'Function', value: TAYLOR_LABELS[viz.params.fn] });
      rows.push(
        { label: 'Error at x0', value: formatNumber(r.error, 3) },
        { label: 'Lagrange bound', value: formatNumber(r.bound, 3) },
        { label: 'Radius of convergence', value: Number.isFinite(r.radius) ? formatNumber(r.radius, 4) : 'infinite' },
      );
      break;
    }
    case 'convolution': {
      const peak = convolutionPeak({ x: viz.params.x, wx: variableValue(viz, 'wx', 1), h: viz.params.h, wh: variableValue(viz, 'wh', 1) });
      rows.unshift({ label: 'x * h', value: `${viz.params.x} * ${viz.params.h}` });
      rows.push({ label: 'Largest y', value: `${formatNumber(peak.value, 4)} at t = ${formatNumber(peak.t, 3)} s` });
      break;
    }
    case 'op-amp': {
      const a = analyzeOpAmp(viz.params.config, opAmpParams(viz));
      rows.unshift({ label: 'Configuration', value: OP_AMP_LABELS[viz.params.config] });
      rows.push(
        { label: 'Ideal gain', value: formatNumber(a.idealGain, 4) },
        { label: 'Actual gain', value: formatNumber(a.actualGain, 6) },
        { label: 'Gain error', value: `${formatNumber(a.gainErrorPct, 3)} %` },
        { label: 'Peak output', value: `${formatNumber(a.peakOut, 4)} V` },
        { label: 'Clipping', value: a.clips ? 'yes' : 'no' },
      );
      break;
    }
    case 'filter': {
      const kind = viz.params.kind;
      const p = { R: variableValue(viz, 'R', 1), C: variableValue(viz, 'C', 1), L: variableValue(viz, 'L', 1) };
      const a = analyzeFilter(kind, p);
      const tone = response(kind, p, Math.pow(10, variableValue(viz, 'logf', 3)));
      rows.unshift({ label: 'Filter', value: FILTER_LABELS[kind] });
      rows.push({ label: a.Q == null ? 'Cutoff fc' : 'Resonance f0', value: `${formatHz(a.fChar)} Hz` });
      if (a.Q != null) rows.push({ label: 'Q', value: formatNumber(a.Q, 4) });
      if (a.bandwidth != null) rows.push({ label: 'Bandwidth', value: `${formatHz(a.bandwidth)} Hz` });
      rows.push(
        { label: 'Test tone', value: `${formatHz(tone.f)} Hz` },
        { label: 'Gain at test tone', value: `${formatNumber(tone.db, 3)} dB` },
        { label: 'Phase at test tone', value: `${formatNumber(tone.phaseDeg, 3)}°` },
      );
      break;
    }
    case 'pipeline': {
      const t = simulatePipeline(viz.params.instructions, viz.params.forwarding);
      rows.push(
        { label: 'Instructions', value: String(viz.params.instructions.length) },
        { label: 'Forwarding', value: viz.params.forwarding ? 'on' : 'off' },
        { label: 'Total cycles', value: String(t.cycles) },
        { label: 'Data stall cycles', value: String(t.stalls) },
        { label: 'Branch penalty', value: `${t.branchPenalty} cycles` },
        { label: 'CPI', value: formatNumber(t.cpi, 3) },
      );
      break;
    }
    case 'cache': {
      const p = viz.params;
      const t = simulateCache(p, p.addresses);
      rows.push(
        { label: 'Geometry', value: `${p.lines} lines × ${p.blockSize} B, ${p.ways === 1 ? 'direct mapped' : p.ways === p.lines ? 'fully associative' : `${p.ways}-way`}` },
        { label: 'Replacement', value: p.policy.toUpperCase() },
        { label: 'Accesses', value: String(p.addresses.length) },
        { label: 'Hits', value: String(t.hits) },
        { label: 'Misses: cold / conflict / capacity', value: `${t.compulsory} / ${t.conflict} / ${t.capacity}` },
      );
      break;
    }
    case 'paging': {
      const p = viz.params;
      const t = simulatePaging(p, p.addresses);
      rows.push(
        { label: 'Frames', value: String(p.frames) },
        { label: 'Page size', value: `${p.pageSize} B` },
        { label: 'Replacement', value: p.policy === 'opt' ? 'Optimal' : p.policy.toUpperCase() },
        { label: 'References', value: String(p.addresses.length) },
        { label: 'Page faults', value: String(t.faults) },
      );
      break;
    }
    case 'heap': {
      const { size, policy, operations } = viz.params;
      const t = simulateHeap(size, policy, operations);
      rows.push(
        { label: 'Heap size', value: `${size} B` },
        { label: 'Placement', value: POLICY_LABELS[policy] },
        { label: 'Operations', value: String(operations.length) },
        { label: 'Failed requests', value: String(t.failed) },
        { label: 'Largest hole at the end', value: `${t.final.largest} of ${t.final.free} free` },
      );
      break;
    }
    case 'graph': {
      const { algorithm, directed, nodes, edges, start, target } = viz.params;
      const t = runGraph(algorithm, { directed, nodes, edges }, start, target);
      rows.push(
        { label: 'Algorithm', value: ALGORITHM_NAMES[algorithm] },
        { label: 'Graph', value: `${nodes.length} nodes, ${edges.length} ${directed ? 'directed' : 'undirected'} edges` },
        { label: 'Start and target', value: `${start} to ${target}` },
        { label: 'Visit order', value: t.order.join(' ') },
        { label: 'Path', value: t.path ? t.path.join(' → ') : 'unreachable' },
        { label: algorithm === 'dijkstra' ? 'Distance' : 'Edges on path', value: t.path ? String(algorithm === 'dijkstra' ? t.distance : t.hops) : '-' },
      );
      break;
    }
    case 'hash-table': {
      const { size, scheme, operations } = viz.params;
      const t = runHash(size, scheme, operations);
      rows.push(
        { label: 'Scheme', value: SCHEME_LABELS[scheme] },
        { label: 'Table size', value: String(size) },
        { label: 'Operations', value: String(operations.length) },
        { label: 'Collisions', value: String(t.collisions) },
        { label: 'Probes', value: String(t.totalProbes) },
        { label: 'Load factor', value: formatNumber(t.loadFactor, 3) },
      );
      break;
    }
    case 'recursion': {
      const { fn, n, memo } = viz.params;
      const t = runRecursion(fn, n, memo && fn === 'fibonacci');
      rows.push(
        { label: 'Call', value: `${fn}(${n})${fn === 'fibonacci' && memo ? ', memoised' : ''}` },
        { label: 'Result', value: t.value },
        { label: 'Calls', value: String(t.calls) },
        { label: 'Deepest stack', value: String(t.maxDepth) },
      );
      break;
    }
    case 'dp': {
      const p = viz.params;
      if (p.problem === 'lcs') {
        const r = lcsTable(p.a, p.b);
        rows.push(
          { label: 'Problem', value: 'Longest common subsequence' },
          { label: 'Strings', value: `${p.a || '(empty)'}, ${p.b || '(empty)'}` },
          { label: 'LCS length', value: String(r.answer) },
          { label: 'One LCS', value: r.lcs || 'empty' },
        );
      } else {
        const r = knapsackTable(p.weights, p.values, p.capacity);
        rows.push(
          { label: 'Problem', value: '0/1 knapsack' },
          { label: 'Items (weight:value)', value: p.weights.map((w, i) => `${w}:${p.values[i]}`).join(', ') || 'none' },
          { label: 'Capacity', value: String(p.capacity) },
          { label: 'Best value', value: String(r.answer) },
          { label: 'Items taken', value: r.items.map((i) => i + 1).join(', ') || 'none' },
        );
      }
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
