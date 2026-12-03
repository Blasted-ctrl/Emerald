import { CATALOGUE, entryForVisualization } from '@/features/lab/catalogue';
import { gradePrediction, predictionTask, reasonIsSubstantive } from '@/features/lab/prediction';
import { parseVisualization, validateVisualization, variableScope, withVariable, type Visualization } from '@/features/lab/schema';

const plot = (): Record<string, unknown> => ({
  version: 1,
  type: 'function-plot',
  title: 'Parabola',
  expressions: ['a x^2'],
  variables: [{ name: 'a', min: -2, max: 2, step: 0.1, value: 1 }],
  ranges: { x: { min: -5, max: 5 }, y: { min: -5, max: 5 } },
});

describe('visualisation schema', () => {
  it('accepts every catalogue default, and each maps back to its entry', () => {
    for (const entry of CATALOGUE) {
      const viz = entry.create();
      const r = validateVisualization(viz);
      if (!r.ok) throw new Error(`${entry.id}: ${r.errors.join('; ')}`);
      expect(r.value).toEqual(viz);
      expect(entryForVisualization(r.value)?.id).toBe(entry.id);
    }
  });

  it('rejects unknown types and versions', () => {
    expect(validateVisualization({ ...plot(), type: 'script' })).toEqual({
      ok: false,
      errors: [expect.stringMatching(/^type: must be one of/)],
    });
    const v2 = validateVisualization({ ...plot(), version: 2 });
    expect(!v2.ok && v2.errors[0]).toMatch(/unsupported version/);
    expect(validateVisualization(null).ok).toBe(false);
    expect(validateVisualization([]).ok).toBe(false);
  });

  it('rejects NaN, infinite and inverted ranges', () => {
    for (const x of [{ min: NaN, max: 1 }, { min: 0, max: Infinity }, { min: 3, max: 1 }, { min: 1, max: 1 }, { min: -1e9, max: 0 }]) {
      const r = validateVisualization({ ...plot(), ranges: { x, y: { min: -1, max: 1 } } });
      expect(r.ok).toBe(false);
    }
  });

  it('rejects too many samples, curves and variables', () => {
    expect(validateVisualization({ ...plot(), samples: 1e6 }).ok).toBe(false);
    expect(validateVisualization({ ...plot(), expressions: ['x', 'x', 'x', 'x', 'x'] }).ok).toBe(false);
    const vars = Array.from({ length: 9 }, (_, i) => ({ name: `v${i}`, min: 0, max: 1, step: 0.1, value: 0 }));
    expect(validateVisualization({ ...plot(), variables: vars }).ok).toBe(false);
  });

  it('checks expressions against declared variables, with positions', () => {
    const r = validateVisualization({ ...plot(), expressions: ['a x^2 + q'] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/^expressions\[0\]: Unknown name 'q' at position 9/);
    const syntax = validateVisualization({ ...plot(), expressions: ['a x^'] });
    expect(!syntax.ok && syntax.errors[0]).toMatch(/ends early/);
  });

  it('validates variables', () => {
    const bad = (variable: Record<string, unknown>) => validateVisualization({ ...plot(), variables: [variable] });
    expect(bad({ name: 'a', min: 0, max: 1, step: 0.1, value: 2 }).ok).toBe(false);
    expect(bad({ name: 'a', min: 0, max: 1, step: 0, value: 0 }).ok).toBe(false);
    expect(bad({ name: 'sin', min: 0, max: 1, step: 0.1, value: 0 }).ok).toBe(false);
    expect(bad({ name: 'x', min: 0, max: 1, step: 0.1, value: 0 }).ok).toBe(false);
    expect(bad({ name: '1a', min: 0, max: 1, step: 0.1, value: 0 }).ok).toBe(false);
    const twice = validateVisualization({
      ...plot(),
      variables: [
        { name: 'a', min: 0, max: 1, step: 0.1, value: 0 },
        { name: 'a', min: 0, max: 1, step: 0.1, value: 0 },
      ],
    });
    expect(!twice.ok && twice.errors[0]).toMatch(/defined twice/);
  });

  it('requires the variables a physical model needs, with physical signs', () => {
    const msd = CATALOGUE.find((e) => e.id === 'mass-spring-damper')!.create();
    const noMass = { ...msd, variables: msd.variables.filter((v) => v.name !== 'm') };
    expect(validateVisualization(noMass).ok).toBe(false);
    const negativeMass = { ...msd, variables: msd.variables.map((v) => (v.name === 'm' ? { ...v, min: -1 } : v)) };
    expect(validateVisualization(negativeMass).ok).toBe(false);
  });

  it('bounds integration work and list sizes', () => {
    const vf = CATALOGUE.find((e) => e.id === 'vector-field')!.create();
    expect(validateVisualization({ ...vf, params: { tEnd: 1000, h: 0.0001 } }).ok).toBe(false);
    const sorting = CATALOGUE.find((e) => e.id === 'sorting')!.create();
    expect(validateVisualization({ ...sorting, params: { algorithm: 'bubble', values: new Array(33).fill(1), target: 0 } }).ok).toBe(false);
    expect(validateVisualization({ ...sorting, params: { algorithm: 'bogo', values: [1], target: 0 } }).ok).toBe(false);
    const lru = CATALOGUE.find((e) => e.id === 'lru')!.create();
    expect(validateVisualization({ ...lru, params: { capacity: 99, accesses: [] } }).ok).toBe(false);
    const ds = CATALOGUE.find((e) => e.id === 'stack-queue')!.create();
    expect(validateVisualization({ ...ds, params: { structure: 'stack', operations: [{ op: 'enqueue', value: 1 }] } }).ok).toBe(false);
  });

  it('drops unknown fields and survives a JSON round trip', () => {
    const r = validateVisualization({ ...plot(), onRender: 'alert(1)', labels: { x: 'x', evil: 1 } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect('onRender' in r.value).toBe(false);
    expect(r.value.labels).toEqual({ x: 'x' });
    expect(parseVisualization(JSON.stringify(r.value))).toEqual({ ok: true, value: r.value });
    expect(parseVisualization('{nope').ok).toBe(false);
  });

  it('reads and sets variables', () => {
    const viz = validateVisualization(plot());
    if (!viz.ok) throw new Error('invalid');
    expect(variableScope(viz.value)).toEqual({ a: 1 });
    expect(variableScope(withVariable(viz.value, 'a', 9))).toEqual({ a: 2 });
  });
});

describe('prediction lab', () => {
  const get = (id: string): Visualization => CATALOGUE.find((e) => e.id === id)!.create();

  it('offers a prediction for experiments with a clear outcome', () => {
    for (const id of ['mass-spring-damper', 'rc-circuit', 'rl-circuit', 'rlc-circuit', 'sorting', 'searching', 'lru', 'phase-portrait', 'matrix-2d']) {
      expect(predictionTask(get(id))).not.toBeNull();
    }
    expect(predictionTask(get('function-plot'))).toBeNull();
  });

  it('computes outcomes from the engines', () => {
    const msd = predictionTask(get('mass-spring-damper'))!;
    expect(msd.outcome.value).toBe('underdamped');
    expect(gradePrediction(msd.spec, { value: 'underdamped' }, msd.outcome).correct).toBe(true);
    expect(gradePrediction(msd.spec, { value: 'overdamped' }, msd.outcome).correct).toBe(false);

    const rc = predictionTask(get('rc-circuit'))!;
    expect(rc.outcome.value).toBe(63.2);
    expect(gradePrediction(rc.spec, { value: 62 }, rc.outcome)).toEqual({ correct: true, error: expect.closeTo(-1.2, 9) });
    expect(gradePrediction(rc.spec, { value: 50 }, rc.outcome).correct).toBe(false);

    const lru = predictionTask(get('lru'))!;
    expect(lru.outcome.value).toBe(7);
    const pp = predictionTask(get('phase-portrait'))!;
    expect(pp.outcome.value).toBe('stable');
    const mx = predictionTask(get('matrix-2d'))!;
    expect(mx.outcome.value).toBe('real');
  });

  it('asks for a reason of a few words', () => {
    expect(reasonIsSubstantive('guess')).toBe(false);
    expect(reasonIsSubstantive('a b c')).toBe(false);
    expect(reasonIsSubstantive('damping is small')).toBe(true);
  });
});
