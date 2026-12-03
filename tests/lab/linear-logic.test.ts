import {
  apply2,
  classifyLinearSystem,
  det2,
  eigen2,
  eigenvalues2,
  multiply2,
  trace2,
  type Mat2,
  type Vec2,
} from '@/features/lab/engines/linear';
import {
  counterStep,
  dFlipFlopStep,
  DETECT_101,
  evaluateLogic,
  gates,
  parseLogic,
  runFsm,
  srLatchStep,
  sumOfProducts,
  toBits,
  truthTable,
  type Bit,
} from '@/features/lab/engines/logic';

function expectEigenpair(m: Mat2, lambda: number, v: Vec2) {
  const [x, y] = apply2(m, v);
  expect(x).toBeCloseTo(lambda * v[0], 9);
  expect(y).toBeCloseTo(lambda * v[1], 9);
  expect(Math.hypot(v[0], v[1])).toBeCloseTo(1, 12);
}

describe('2x2 matrices', () => {
  it('computes determinant, trace and products', () => {
    const m: Mat2 = [1, 2, 3, 4];
    expect(det2(m)).toBe(-2);
    expect(trace2(m)).toBe(5);
    expect(multiply2(m, [1, 0, 0, 1])).toEqual([1, 2, 3, 4]);
    expect(multiply2([0, -1, 1, 0], [0, -1, 1, 0]).map((x) => x + 0)).toEqual([-1, 0, 0, -1]);
  });

  it('finds distinct real eigenpairs', () => {
    const m: Mat2 = [2, 1, 1, 2];
    const e = eigen2(m);
    expect(e.kind).toBe('real');
    if (e.kind !== 'real') return;
    expect(e.values[0]).toBeCloseTo(1, 12);
    expect(e.values[1]).toBeCloseTo(3, 12);
    expectEigenpair(m, e.values[0], e.vectors[0]);
    expectEigenpair(m, e.values[1], e.vectors[1]);
    for (const mm of [[2, 0, 0, 3], [0, 0, 0, 5], [1, 2, 3, 4], [4, 0, 1, -1]] as Mat2[]) {
      const ee = eigen2(mm);
      expect(ee.kind).toBe('real');
      if (ee.kind === 'real') ee.values.forEach((l, i) => expectEigenpair(mm, l, ee.vectors[i]!));
    }
  });

  it('handles repeated eigenvalues: defective and scalar matrices', () => {
    const shear = eigen2([1, 1, 0, 1]);
    expect(shear.kind).toBe('repeated');
    if (shear.kind === 'repeated') {
      expect(shear.value).toBeCloseTo(1, 12);
      expect(shear.vectors).toHaveLength(1);
      expectEigenpair([1, 1, 0, 1], 1, shear.vectors[0]!);
    }
    const scalar = eigen2([2, 0, 0, 2]);
    expect(scalar.kind === 'repeated' && scalar.vectors.length).toBe(2);
  });

  it('finds complex eigenvalues and a complex eigenvector', () => {
    const rot: Mat2 = [0, -1, 1, 0];
    const [l1, l2] = eigenvalues2(rot);
    expect(l1).toEqual({ re: 0, im: 1 });
    expect(l2).toEqual({ re: 0, im: -1 });
    const m: Mat2 = [1, -2, 3, 0.5];
    const e = eigen2(m);
    expect(e.kind).toBe('complex');
    if (e.kind !== 'complex') return;
    // A (u + i w) = (re + i im)(u + i w)
    const { re, im } = e.value;
    const u = e.vector.re;
    const w = e.vector.im;
    const Au = apply2(m, u);
    const Aw = apply2(m, w);
    expect(Au[0]).toBeCloseTo(re * u[0] - im * w[0], 9);
    expect(Au[1]).toBeCloseTo(re * u[1] - im * w[1], 9);
    expect(Aw[0]).toBeCloseTo(re * w[0] + im * u[0], 9);
    expect(Aw[1]).toBeCloseTo(re * w[1] + im * u[1], 9);
    expect(re).toBeCloseTo(0.75, 12);
  });
});

describe('phase portrait classification', () => {
  it.each([
    [[1, 0, 0, -1], 'saddle', 'unstable'],
    [[-1, 0, 0, -2], 'node', 'stable'],
    [[1, 0, 0, 2], 'node', 'unstable'],
    [[-0.5, 2, -2, -0.5], 'spiral', 'stable'],
    [[0.2, -1, 1, 0.2], 'spiral', 'unstable'],
    [[0, 1, -1, 0], 'center', 'neutral'],
    [[-1, 1, 0, -1], 'degenerate-node', 'stable'],
    [[2, 0, 0, 2], 'star', 'unstable'],
    [[1, 0, 0, 0], 'non-isolated', 'unstable'],
  ] as [Mat2, string, string][])('%j is a %s (%s)', (m, type, stability) => {
    const c = classifyLinearSystem(m);
    expect(c.type).toBe(type);
    expect(c.stability).toBe(stability);
    expect(c.discriminant).toBeCloseTo(c.trace ** 2 - 4 * c.det, 12);
  });
});

describe('logic', () => {
  it('implements the gates', () => {
    const pairs: [Bit, Bit][] = [[0, 0], [0, 1], [1, 0], [1, 1]];
    expect(pairs.map(([a, b]) => gates.AND(a, b))).toEqual([0, 0, 0, 1]);
    expect(pairs.map(([a, b]) => gates.OR(a, b))).toEqual([0, 1, 1, 1]);
    expect(pairs.map(([a, b]) => gates.XOR(a, b))).toEqual([0, 1, 1, 0]);
    expect(pairs.map(([a, b]) => gates.NAND(a, b))).toEqual([1, 1, 1, 0]);
    expect(pairs.map(([a, b]) => gates.NOR(a, b))).toEqual([1, 0, 0, 0]);
    expect([gates.NOT(0), gates.NOT(1)]).toEqual([1, 0]);
  });

  it('builds truth tables in binary order with minterms', () => {
    const t = truthTable('A XOR B');
    expect(t.variables).toEqual(['A', 'B']);
    expect(t.rows.map((r) => r.output)).toEqual([0, 1, 1, 0]);
    expect(t.minterms).toEqual([1, 2]);
    expect(sumOfProducts(t)).toBe("A'B + AB'");
    expect(truthTable('A OR NOT A').minterms).toHaveLength(2);
    expect(sumOfProducts(truthTable('A AND NOT A'))).toBe('0');
    expect(sumOfProducts(truthTable('A + !A'))).toBe('1');
  });

  it('follows precedence NOT > AND > XOR > OR and accepts symbols', () => {
    const p = parseLogic('A OR B AND C');
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(evaluateLogic(p.ast, { A: 1, B: 0, C: 0 })).toBe(1);
    expect(evaluateLogic(p.ast, { A: 0, B: 1, C: 0 })).toBe(0);
    expect(truthTable("(A & B)' | C").rows.map((r) => r.output)).toEqual(truthTable('A NAND B OR C').rows.map((r) => r.output));
    // NAND is not associative: grouping is left to right.
    expect(truthTable('A NAND B NAND C').rows.map((r) => r.output)).toEqual(truthTable('(A NAND B) NAND C').rows.map((r) => r.output));
    expect(truthTable('A ^ B ^ C').minterms).toEqual([1, 2, 4, 7]);
    // De Morgan
    expect(truthTable('NOT (A OR B)').rows.map((r) => r.output)).toEqual(truthTable('!A & !B').rows.map((r) => r.output));
  });

  it('reports parse errors and input limits', () => {
    expect(parseLogic('A AND').ok).toBe(false);
    expect(parseLogic('(A OR B').ok).toBe(false);
    const bad = parseLogic('A $ B');
    expect(!bad.ok && bad.error.position).toBe(2);
    expect(parseLogic('A B C D E F G'.split(' ').join(' AND ')).ok).toBe(false);
  });

  it('steps an SR latch, flagging S = R = 1', () => {
    let s = { q: 0 as Bit, qBar: 1 as Bit, invalid: false };
    s = srLatchStep(s, 1, 0);
    expect(s).toEqual({ q: 1, qBar: 0, invalid: false });
    s = srLatchStep(s, 0, 0);
    expect(s.q).toBe(1);
    s = srLatchStep(s, 0, 1);
    expect(s.q).toBe(0);
    expect(srLatchStep(s, 1, 1)).toEqual({ q: 0, qBar: 0, invalid: true });
  });

  it('captures D only on rising clock edges', () => {
    let s = { q: 0 as Bit, clk: 0 as Bit };
    s = dFlipFlopStep(s, 1, 0);
    expect(s.q).toBe(0);
    s = dFlipFlopStep(s, 1, 1);
    expect(s.q).toBe(1);
    s = dFlipFlopStep(s, 0, 1); // clock still high: no edge
    expect(s.q).toBe(1);
    s = dFlipFlopStep(s, 0, 0);
    s = dFlipFlopStep(s, 0, 1);
    expect(s.q).toBe(0);
  });

  it('counts with wrap-around', () => {
    let c = 0;
    const seen: number[] = [];
    for (let i = 0; i < 9; i++) seen.push((c = counterStep(c, 3)));
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 0, 1]);
    expect(counterStep(0, 3, 'down')).toBe(7);
    expect(toBits(5, 3)).toEqual([1, 0, 1]);
  });

  it('runs the 101 detector with overlap', () => {
    const steps = runFsm(DETECT_101, '1010101'.split(''));
    expect(steps.map((s) => s.output)).toEqual([0, 0, 1, 0, 1, 0, 1]);
    expect(() => runFsm(DETECT_101, ['2'])).toThrow(/No transition/);
  });
});
