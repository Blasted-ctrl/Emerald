import {
  checkEquivalence,
  compileExpression,
  derivative,
  describeEquivalence,
  evaluateExpression,
  formatAst,
  parseExpression,
  simpson,
} from '@/features/lab/engines/expression';

const ev = (s: string, scope: Record<string, number> = {}) => evaluateExpression(s, scope);

describe('expression parser and evaluator', () => {
  it('follows the usual precedence and associativity', () => {
    expect(ev('1 + 2 * 3')).toBe(7);
    expect(ev('(1 + 2) * 3')).toBe(9);
    expect(ev('2 ^ 3 ^ 2')).toBe(512);
    expect(ev('-2 ^ 2')).toBe(-4);
    expect(ev('2 ^ -1')).toBe(0.5);
    expect(ev('8 / 4 / 2')).toBe(1);
    expect(ev('10 - 3 - 2')).toBe(5);
    expect(ev('--3')).toBe(3);
  });

  it('supports implicit multiplication', () => {
    expect(ev('2x', { x: 3 })).toBe(6);
    expect(ev('2x^2', { x: 3 })).toBe(18);
    expect(ev('3(x + 1)', { x: 1 })).toBe(6);
    expect(ev('(x + 1)(x - 1)', { x: 3 })).toBe(8);
    expect(ev('2pi')).toBeCloseTo(2 * Math.PI, 12);
    expect(ev('1/2x', { x: 4 })).toBe(2);
  });

  it('splits runs of letters into known names when variables are declared', () => {
    const r = parseExpression('xy + 2ab', { variables: ['x', 'y', 'a', 'b'] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.evaluate({ x: 2, y: 3, a: 1, b: 5 })).toBe(16);
    const s = parseExpression('sinx', { variables: ['x'] });
    expect(s.ok && s.value.evaluate({ x: 1 })).toBeCloseTo(Math.sin(1), 12);
  });

  it('applies functions with and without brackets', () => {
    expect(ev('sin(pi/2)')).toBeCloseTo(1, 12);
    expect(ev('sin x^2', { x: 2 })).toBeCloseTo(Math.sin(4), 12);
    expect(ev('max(1, 5, 3)')).toBe(5);
    expect(ev('min(4, -2)')).toBe(-2);
    expect(ev('ln(e)')).toBeCloseTo(1, 12);
    expect(ev('log(1000)')).toBeCloseTo(3, 12);
    expect(ev('sqrt(16) + abs(-3) + floor(2.7) + ceil(2.1)')).toBe(12);
    expect(ev('cosh(0) + tanh(0) + sinh(0) + exp(0)')).toBe(2);
    expect(ev('atan(1) * 4')).toBeCloseTo(Math.PI, 12);
  });

  it('accepts unicode operators and scientific notation', () => {
    expect(ev('6 ÷ 2 × 3 − 1')).toBe(8);
    expect(ev('1.5e3 + .5')).toBe(1500.5);
    expect(ev('2 ** 10')).toBe(1024);
    expect(ev('π')).toBeCloseTo(Math.PI, 12);
  });

  it('returns NaN or infinity for domain errors instead of throwing', () => {
    expect(ev('sqrt(-1)')).toBeNaN();
    expect(ev('1/0')).toBe(Infinity);
    expect(ev('ln(0)')).toBe(-Infinity);
  });

  it('reports errors with positions', () => {
    const cases: [string, RegExp, number][] = [
      ['1 +', /ends early/, 3],
      ['(1 + 2', /Expected '\)'/, 6],
      ['1 + 2)', /Unmatched '\)'/, 5],
      ['2 $ 3', /Unexpected character '\$' at position 3/, 2],
      ['', /empty/, 0],
      ['sin(1, 2)', /one argument/, 0],
      ['foo + 1', /Unknown name 'foo' at position 1/, 0],
    ];
    for (const [src, msg, pos] of cases) {
      const r = parseExpression(src, { variables: ['x'] });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error.message).toMatch(msg);
        expect(r.error.position).toBe(pos);
      }
    }
  });

  it('never executes code: names outside the whitelist are plain variables or errors', () => {
    expect(parseExpression('constructor', { variables: ['x'] }).ok).toBe(false);
    expect(parseExpression('process.exit(1)').ok).toBe(false);
    const r = parseExpression('constructor + 1');
    expect(r.ok && r.value.evaluate({})).toBeNaN();
  });

  it('rejects very long and very deep input', () => {
    expect(parseExpression('1+'.repeat(200) + '1').ok).toBe(false);
    expect(parseExpression('('.repeat(80) + '1' + ')'.repeat(80)).ok).toBe(false);
  });

  it('lists the variables an expression reads', () => {
    const r = parseExpression('a sin(b x) + c');
    expect(r.ok && r.value.variables).toEqual(['a', 'b', 'c', 'x']);
    const p = parseExpression('-x^2');
    expect(p.ok && formatAst(p.value.ast)).toBe('-((x ^ 2))');
  });
});

describe('numerical calculus', () => {
  it('differentiates smooth functions to high accuracy', () => {
    expect(derivative(Math.sin, 1)).toBeCloseTo(Math.cos(1), 9);
    expect(derivative((x) => x ** 3, 2)).toBeCloseTo(12, 8);
    const f = compileExpression('exp(2x)', ['x']);
    expect(derivative((x) => f({ x }), 0.5)).toBeCloseTo(2 * Math.exp(1), 7);
  });

  it("integrates with Simpson's rule", () => {
    expect(simpson(Math.sin, 0, Math.PI)).toBeCloseTo(2, 8);
    expect(simpson((x) => x * x, 0, 3, 2)).toBeCloseTo(9, 12); // exact for cubics
    expect(simpson((x) => Math.exp(-x * x), -6, 6, 512)).toBeCloseTo(Math.sqrt(Math.PI), 9);
    expect(simpson((x) => x, 1, 1)).toBe(0);
  });
});

describe('numeric equivalence', () => {
  it('agrees on identities and reports honestly', () => {
    const r = checkEquivalence('(x + 1)^2', 'x^2 + 2x + 1');
    expect(r.status).toBe('agree');
    expect(r.tested).toBe(64);
    expect(describeEquivalence(r)).toMatch(/not a proof/);
    expect(checkEquivalence('sin(x)^2 + cos(x)^2', '1').status).toBe('agree');
    expect(checkEquivalence('ln(a b)', 'ln(a) + ln(b)', { range: [0.1, 10] }).status).toBe('agree');
  });

  it('finds counterexamples', () => {
    const r = checkEquivalence('(x + 1)^2', 'x^2 + 1');
    expect(r.status).toBe('differ');
    expect(r.counterexample).toBeDefined();
    expect(describeEquivalence(r)).toMatch(/^Different at x = /);
    // Defined on different domains: sqrt(x)^2 is undefined for x < 0.
    expect(checkEquivalence('sqrt(x)^2', 'x').status).toBe('differ');
  });

  it('is deterministic for a seed', () => {
    const a = checkEquivalence('x^3', 'x^3 + 1e-3', { seed: 3 });
    const b = checkEquivalence('x^3', 'x^3 + 1e-3', { seed: 3 });
    expect(a).toEqual(b);
  });

  it('is undetermined when almost nothing is defined', () => {
    expect(checkEquivalence('sqrt(-1 - x^2)', 'ln(-1 - x^2)').status).toBe('undetermined');
  });
});
