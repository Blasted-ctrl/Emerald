/**
 * @jest-environment node
 */
import { checkDerivative, checkSolutions } from '@/features/verify/checks';
import { compareUnits, parseUnit } from '@/features/verify/units';

describe('derivative check', () => {
  it('accepts a correct derivative and rejects a wrong one with a counterexample', () => {
    expect(checkDerivative('sin(x^2)', '2x cos(x^2)').status).toBe('agree');
    const r = checkDerivative('x^3', '3x');
    expect(r.status).toBe('differ');
  });

  it('copes with restricted domains', () => {
    expect(checkDerivative('sqrt(x)', '1/(2 sqrt(x))').status).toBe('agree');
    expect(checkDerivative('ln(x)', '1/x').status).toBe('agree');
  });

  it('refuses other free variables', () => {
    expect(checkDerivative('a x^2', '2a x')).toMatchObject({ status: 'error' });
  });
});

describe('solution check', () => {
  it('confirms correct roots and reports a missed one', () => {
    const r = checkSolutions('x^2 - 5x + 6 = 0', ['2']);
    expect(r.status).toBe('checked');
    if (r.status !== 'checked') return;
    expect(r.claimed[0]!.ok).toBe(true);
    expect(r.missed.map((m) => Math.round(m * 1e6) / 1e6)).toEqual([3]);
  });

  it('flags a wrong claimed solution and accepts constants like pi', () => {
    const r = checkSolutions('sin(x) = 0', ['x = pi', '1'], [-1, 4]);
    if (r.status !== 'checked') throw new Error('expected a result');
    expect(r.claimed.map((c) => c.ok)).toEqual([true, false]);
    expect(r.missed.map((m) => Math.round(m * 1e6) / 1e6)).toEqual([0]);
  });

  it('does not report a pole as a root', () => {
    const r = checkSolutions('1/x = 0', []);
    if (r.status !== 'checked') throw new Error('expected a result');
    expect(r.missed).toEqual([]);
  });

  it('needs exactly one unknown', () => {
    expect(checkSolutions('x + y = 1', [])).toMatchObject({ status: 'error' });
    expect(checkSolutions('x = 1 = 2', [])).toMatchObject({ status: 'error' });
  });
});

describe('units', () => {
  it('reduces derived units to base dimensions', () => {
    const r = compareUnits('N', 'kg*m/s^2');
    expect(r).toMatchObject({ ok: true, same: true, factor: 1 });
  });

  it('handles prefixes, spaces, brackets and superscripts', () => {
    expect(compareUnits('kJ', 'N m')).toMatchObject({ same: true, factor: 1000 });
    expect(compareUnits('µF', 'F')).toMatchObject({ same: true });
    expect((compareUnits('µF', 'F') as { factor: number }).factor).toBeCloseTo(1e-6);
    expect(compareUnits('J/(mol K)', 'kg m^2 s^-2 mol^-1 K^-1')).toMatchObject({ same: true, factor: 1 });
    expect(compareUnits('m²', 'm^2')).toMatchObject({ same: true });
    expect(compareUnits('V', 'W/A')).toMatchObject({ same: true });
    expect(compareUnits('ohm', 'V/A')).toMatchObject({ same: true });
    expect(compareUnits('km/h', 'm/s')).toMatchObject({ same: true });
    expect((compareUnits('km/h', 'm/s') as { factor: number }).factor).toBeCloseTo(1 / 3.6);
  });

  it('reports a mismatch and unknown units', () => {
    expect(compareUnits('J', 'W')).toMatchObject({ ok: true, same: false });
    expect(parseUnit('furlong')).toMatchObject({ ok: false });
    expect(parseUnit('m^x')).toMatchObject({ ok: false });
  });
});
