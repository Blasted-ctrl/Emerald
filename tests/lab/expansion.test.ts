import { CATALOGUE, entryForVisualization } from '@/features/lab/catalogue';
import { gradePrediction, predictionTask } from '@/features/lab/prediction';
import { validateVisualization, withVariable, type Visualization } from '@/features/lab/schema';
import { summarizeVisualization } from '@/features/lab/summary';

/** Catalogue entries added by the Lab expansion (rows 2.31, 2.32 and 3.16). */
const NEW_ENTRIES = [
  'fourier-series',
  'fourier-transform',
  'taylor',
  'convolution',
  'sampling',
  'op-amp',
  'rc-filter',
  'rlc-filter',
  'graph',
  'hash-table',
  'recursion',
  'dp',
  'pipeline',
  'cache',
  'paging',
  'heap',
] as const;

const get = (id: string): Visualization => CATALOGUE.find((e) => e.id === id)!.create();
const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

/** A copy of a catalogue default with some params replaced, as untyped input for the validator. */
function withParams(id: string, params: Record<string, unknown>): Record<string, unknown> {
  const viz = get(id) as unknown as Record<string, unknown>;
  return { ...viz, params: { ...(viz.params as Record<string, unknown>), ...params } };
}

function withVariableBounds(id: string, name: string, bounds: Record<string, number>): Record<string, unknown> {
  const viz = get(id);
  return { ...viz, variables: viz.variables.map((v) => (v.name === name ? { ...v, ...bounds } : v)) };
}

const ok = (input: unknown) => validateVisualization(input).ok;

describe('Lab expansion catalogue', () => {
  it('has every new entry, valid and mapped back to itself', () => {
    for (const id of NEW_ENTRIES) {
      const viz = get(id);
      const r = validateVisualization(viz);
      if (!r.ok) throw new Error(`${id}: ${r.errors.join('; ')}`);
      expect(r.value).toEqual(viz);
      expect(entryForVisualization(r.value)?.id).toBe(id);
    }
  });

  it('maps every filter kind to the RC or RLC entry', () => {
    const rc = get('rc-filter');
    const rlc = get('rlc-filter');
    if (rc.type !== 'filter' || rlc.type !== 'filter') throw new Error('expected filters');
    expect(entryForVisualization({ ...rc, params: { kind: 'rc-high' } })?.id).toBe('rc-filter');
    for (const kind of ['rlc-low', 'rlc-high', 'rlc-band', 'rlc-notch'] as const) {
      expect(entryForVisualization({ ...rlc, params: { kind } })?.id).toBe('rlc-filter');
    }
  });
});

describe('Lab expansion schema', () => {
  it('rejects unknown choices', () => {
    expect(ok(withParams('fourier-series', { wave: 'sine' }))).toBe(false);
    expect(ok(withParams('fourier-transform', { pulse: 'dirac' }))).toBe(false);
    expect(ok(withParams('taylor', { fn: 'tan' }))).toBe(false);
    expect(ok(withParams('convolution', { h: 'step' }))).toBe(false);
    expect(ok(withParams('op-amp', { config: 'integrator' }))).toBe(false);
    expect(ok(withParams('rc-filter', { kind: 'rc-band' }))).toBe(false);
    expect(ok(withParams('cache', { policy: 'random' }))).toBe(false);
    expect(ok(withParams('paging', { policy: 'clock' }))).toBe(false);
    expect(ok(withParams('heap', { policy: 'buddy' }))).toBe(false);
    expect(ok(withParams('graph', { algorithm: 'astar' }))).toBe(false);
    expect(ok(withParams('hash-table', { scheme: 'cuckoo' }))).toBe(false);
    expect(ok(withParams('recursion', { fn: 'ackermann' }))).toBe(false);
    expect(ok(withParams('dp', { problem: 'tsp' }))).toBe(false);
  });

  it('keeps harmonic counts and Taylor degrees whole and bounded', () => {
    expect(ok(withVariableBounds('fourier-series', 'N', { step: 0.5 }))).toBe(false);
    expect(ok(withVariableBounds('fourier-series', 'N', { max: 500 }))).toBe(false);
    expect(ok(withVariableBounds('fourier-series', 'N', { min: 0, value: 1 }))).toBe(false);
    expect(ok(withVariableBounds('taylor', 'n', { max: 31 }))).toBe(false);
    const noN = get('fourier-series');
    expect(ok({ ...noN, variables: noN.variables.filter((v) => v.name !== 'N') })).toBe(false);
  });

  it('keeps the Taylor centre and measuring point inside the function’s domain', () => {
    const ln = withParams('taylor', { fn: 'ln1p' });
    // The default sliders reach -3 and -6, outside ln(1 + x).
    expect(ok(ln)).toBe(false);
    const fixed = {
      ...ln,
      variables: (ln.variables as Visualization['variables']).map((v) => (v.name === 'n' ? v : { ...v, min: -0.9, max: 3, value: 0.5 })),
    };
    expect(ok(fixed)).toBe(true);
    const geo = { ...fixed, params: { fn: 'geometric' } };
    // 1/(1 - x) needs both below 1.
    expect(ok(geo)).toBe(false);
    expect(ok({ ...geo, variables: (geo.variables as Visualization['variables']).map((v) => (v.name === 'n' ? v : { ...v, max: 0.9 })) })).toBe(true);
  });

  it('requires physical component values', () => {
    expect(ok(withVariableBounds('rc-filter', 'C', { min: 0 }))).toBe(false);
    expect(ok(withVariableBounds('op-amp', 'Rin', { min: 0 }))).toBe(false);
    expect(ok(withVariableBounds('op-amp', 'logA', { max: 12 }))).toBe(false);
    expect(ok(withVariableBounds('sampling', 'fs', { min: 0, value: 10 }))).toBe(false);
    // An RLC filter needs L; an RC filter does not.
    const rlc = get('rlc-filter');
    expect(ok({ ...rlc, variables: rlc.variables.filter((v) => v.name !== 'L') })).toBe(false);
    expect(ok(withParams('rc-filter', { kind: 'rlc-low' }))).toBe(false);
  });

  it('bounds pipeline programs and coerces taken to branches only', () => {
    const add = { op: 'add', rd: 1, rs: 2, rt: 3, taken: false };
    expect(ok(withParams('pipeline', { instructions: [] }))).toBe(false);
    expect(ok(withParams('pipeline', { instructions: new Array(13).fill(add) }))).toBe(false);
    expect(ok(withParams('pipeline', { instructions: [{ ...add, rd: 32 }] }))).toBe(false);
    expect(ok(withParams('pipeline', { instructions: [{ ...add, op: 'mul' }] }))).toBe(false);
    expect(ok(withParams('pipeline', { forwarding: 'yes' }))).toBe(false);
    const r = validateVisualization(withParams('pipeline', { instructions: [{ ...add, taken: true }, { op: 'beq', rs: 1, rt: 2, taken: true }] }));
    if (!r.ok || r.value.type !== 'pipeline') throw new Error('expected a valid pipeline');
    expect(r.value.params.instructions.map((i) => i.taken)).toEqual([false, true]);
    expect(r.value.params.instructions[1]).toEqual({ op: 'beq', rd: 0, rs: 1, rt: 2, taken: true });
  });

  it('checks cache and paging geometry', () => {
    expect(ok(withParams('cache', { lines: 6 }))).toBe(false);
    expect(ok(withParams('cache', { blockSize: 12 }))).toBe(false);
    expect(ok(withParams('cache', { ways: 8 }))).toBe(false);
    expect(ok(withParams('cache', { ways: 4 }))).toBe(true);
    expect(ok(withParams('cache', { addresses: [70000] }))).toBe(false);
    expect(ok(withParams('cache', { addresses: new Array(41).fill(0) }))).toBe(false);
    expect(ok(withParams('paging', { pageSize: 300 }))).toBe(false);
    expect(ok(withParams('paging', { frames: 9 }))).toBe(false);
    expect(ok(withParams('paging', { addresses: [1.5] }))).toBe(false);
  });

  it('checks heap operations', () => {
    expect(ok(withParams('heap', { size: 8 }))).toBe(false);
    expect(ok(withParams('heap', { operations: [{ op: 'alloc', name: '1A', size: 4 }] }))).toBe(false);
    expect(ok(withParams('heap', { operations: [{ op: 'alloc', name: 'A', size: 0 }] }))).toBe(false);
    expect(ok(withParams('heap', { operations: [{ op: 'realloc', name: 'A' }] }))).toBe(false);
    // Freeing a name never allocated is valid data: the engine reports it as an error step.
    expect(ok(withParams('heap', { operations: [{ op: 'free', name: 'Z' }] }))).toBe(true);
  });

  it('checks graphs: known nodes, no self loops or repeated edges', () => {
    const edge = (from: string, to: string, weight = 1) => ({ from, to, weight });
    expect(ok(withParams('graph', { edges: [edge('A', 'Z')] }))).toBe(false);
    expect(ok(withParams('graph', { edges: [edge('A', 'A')] }))).toBe(false);
    expect(ok(withParams('graph', { edges: [edge('A', 'B'), edge('B', 'A')] }))).toBe(false);
    // Directed graphs may have both directions.
    expect(ok(withParams('graph', { directed: true, edges: [edge('A', 'B'), edge('B', 'A')] }))).toBe(true);
    expect(ok(withParams('graph', { edges: [edge('A', 'B', -1)] }))).toBe(false);
    expect(ok(withParams('graph', { start: 'Q' }))).toBe(false);
    expect(ok(withParams('graph', { nodes: ['A', 'A', 'B'], edges: [] }))).toBe(false);
    expect(ok(withParams('graph', { nodes: 'ABCDEFGHI'.split(''), edges: [] }))).toBe(false);
  });

  it('checks hash tables, recursion limits and DP inputs', () => {
    expect(ok(withParams('hash-table', { size: 2 }))).toBe(false);
    expect(ok(withParams('hash-table', { operations: [{ op: 'insert', key: -1 }] }))).toBe(false);
    expect(ok(withParams('recursion', { fn: 'fibonacci', n: 10 }))).toBe(false);
    expect(ok(withParams('recursion', { fn: 'hanoi', n: 0 }))).toBe(false);
    expect(ok(withParams('recursion', { fn: 'power', n: 64 }))).toBe(true);
    expect(ok(withParams('dp', { weights: [1, 2], values: [3] }))).toBe(false);
    expect(ok(withParams('dp', { a: 'TOO-LONG' }))).toBe(false);
    expect(ok(withParams('dp', { a: 'ABCDEFGHIJK' }))).toBe(false);
    expect(ok(withParams('dp', { capacity: 21 }))).toBe(false);
  });
});

describe('Lab expansion predictions', () => {
  it('offers a prediction for every new experiment', () => {
    for (const id of NEW_ENTRIES) expect(predictionTask(get(id))).not.toBeNull();
  });

  it('computes the catalogue defaults’ outcomes from the engines', () => {
    const outcome = (id: string) => predictionTask(get(id))!.outcome.value;
    expect(outcome('fourier-series')).toBe('odd-1/n');
    expect(outcome('fourier-transform')).toBe(1); // area of a unit rectangle 1 s wide
    expect(outcome('sampling')).toBe(3); // 7 Hz sampled at 10 Hz
    expect(outcome('taylor')).toBe('no'); // sin, degree 5 at x0 = 2: error 0.024
    expect(outcome('convolution')).toBeCloseTo(0.5 * (1 - Math.exp(-2)), 3); // rect 1 s wide through e^(-t/0.5), peak at t = 1
    expect(outcome('op-amp')).toBeCloseTo(4.7, 2);
    expect(outcome('rc-filter')).toBeCloseTo(-16.1, 1);
    expect(outcome('rlc-filter')).toBeCloseTo(0, 1);
    expect(outcome('graph')).toBe(3);
    expect(outcome('hash-table')).toBe(3);
    expect(outcome('recursion')).toBe(15);
    expect(outcome('dp')).toBe(4);
    expect(outcome('pipeline')).toBe(20);
    expect(outcome('cache')).toBe(3);
    expect(outcome('paging')).toBe(9);
    expect(outcome('heap')).toBe(1);
  });

  it('follows the current settings', () => {
    const fs = withVariable(get('sampling'), 'fs', 20);
    expect(predictionTask(fs)!.outcome.value).toBe(7); // below Nyquist: no alias
    const heap = get('heap');
    if (heap.type !== 'heap') throw new Error('expected heap');
    expect(predictionTask({ ...heap, params: { ...heap.params, policy: 'best' } })!.outcome.value).toBe(0);
    const paging = get('paging');
    if (paging.type !== 'paging') throw new Error('expected paging');
    expect(predictionTask({ ...paging, params: { ...paging.params, frames: 4 } })!.outcome.value).toBe(10); // Belady's anomaly
    expect(predictionTask({ ...paging, params: { ...paging.params, policy: 'opt' } })!.outcome.value).toBe(7);
    const pipe = get('pipeline');
    if (pipe.type !== 'pipeline') throw new Error('expected pipeline');
    expect(predictionTask({ ...pipe, params: { ...pipe.params, forwarding: true } })!.outcome.value).toBe(14);
    const rc = withVariable(get('rc-filter'), 'logf', 3.2); // about fc = 1591.5 Hz
    expect(predictionTask(rc)!.outcome.value).toBeCloseTo(-3, 0);
    const graph = get('graph');
    if (graph.type !== 'graph') throw new Error('expected graph');
    expect(predictionTask({ ...graph, params: { ...graph.params, algorithm: 'dijkstra' } })!.outcome.value).toBe(13);
    expect(predictionTask({ ...graph, params: { ...graph.params, algorithm: 'dfs' } })!.spec.kind).toBe('choice');
    const dp = get('dp');
    if (dp.type !== 'dp') throw new Error('expected dp');
    expect(predictionTask({ ...dp, params: { ...dp.params, problem: 'knapsack' } })!.outcome.value).toBe(9);
    const memo = get('recursion');
    if (memo.type !== 'recursion') throw new Error('expected recursion');
    expect(predictionTask({ ...memo, params: { ...memo.params, memo: true } })!.outcome.value).toBe(9); // 2n - 1
  });

  it('grades within the stated tolerance', () => {
    const t = predictionTask(get('sampling'))!;
    expect(gradePrediction(t.spec, { value: 3.2 }, t.outcome).correct).toBe(true);
    expect(gradePrediction(t.spec, { value: 7 }, t.outcome).correct).toBe(false);
    const cycles = predictionTask(get('pipeline'))!;
    expect(gradePrediction(cycles.spec, { value: 19 }, cycles.outcome).correct).toBe(false);
    const harmonics = predictionTask(get('fourier-series'))!;
    expect(gradePrediction(harmonics.spec, { value: 'odd-1/n' }, harmonics.outcome).correct).toBe(true);
  });
});

describe('Lab expansion summaries', () => {
  it('reports engine results for comparisons', () => {
    expect(value(summarizeVisualization(get('pipeline')), 'Total cycles')).toBe('20');
    expect(value(summarizeVisualization(get('cache')), 'Hits')).toBe('3');
    expect(value(summarizeVisualization(get('paging')), 'Page faults')).toBe('9');
    expect(value(summarizeVisualization(get('dp')), 'LCS length')).toBe('4');
    expect(value(summarizeVisualization(get('recursion')), 'Calls')).toBe('15');
    expect(value(summarizeVisualization(get('rc-filter')), 'Cutoff fc')).toBe('1.59k Hz'); // 1/(2π · 1 kΩ · 100 nF)
    expect(value(summarizeVisualization(get('sampling')), 'Tone 1 appears at')).toBe('3 Hz');
  });
});
