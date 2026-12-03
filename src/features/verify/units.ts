/**
 * Dimensional analysis for SI units. A unit string such as "kg*m/s^2",
 * "kN m", "µF" or "J/(mol K)" parses to a scale factor and exponents of the
 * seven base dimensions, so two units can be compared and converted.
 */
export const BASE = ['m', 'kg', 's', 'A', 'K', 'mol', 'cd'] as const;
export type Dims = [number, number, number, number, number, number, number];

export type Unit = { scale: number; dims: Dims };

const d = (m = 0, kg = 0, s = 0, A = 0, K = 0, mol = 0, cd = 0): Dims => [m, kg, s, A, K, mol, cd];

/** Units without a prefix. Grams are the base for prefixes (kg = k + g). */
const UNITS: Record<string, Unit> = {
  m: { scale: 1, dims: d(1) },
  g: { scale: 1e-3, dims: d(0, 1) },
  s: { scale: 1, dims: d(0, 0, 1) },
  A: { scale: 1, dims: d(0, 0, 0, 1) },
  K: { scale: 1, dims: d(0, 0, 0, 0, 1) },
  mol: { scale: 1, dims: d(0, 0, 0, 0, 0, 1) },
  cd: { scale: 1, dims: d(0, 0, 0, 0, 0, 0, 1) },
  N: { scale: 1, dims: d(1, 1, -2) },
  J: { scale: 1, dims: d(2, 1, -2) },
  W: { scale: 1, dims: d(2, 1, -3) },
  Pa: { scale: 1, dims: d(-1, 1, -2) },
  Hz: { scale: 1, dims: d(0, 0, -1) },
  C: { scale: 1, dims: d(0, 0, 1, 1) },
  V: { scale: 1, dims: d(2, 1, -3, -1) },
  Ω: { scale: 1, dims: d(2, 1, -3, -2) },
  ohm: { scale: 1, dims: d(2, 1, -3, -2) },
  S: { scale: 1, dims: d(-2, -1, 3, 2) },
  F: { scale: 1, dims: d(-2, -1, 4, 2) },
  H: { scale: 1, dims: d(2, 1, -2, -2) },
  T: { scale: 1, dims: d(0, 1, -2, -1) },
  Wb: { scale: 1, dims: d(2, 1, -2, -1) },
  L: { scale: 1e-3, dims: d(3) },
  min: { scale: 60, dims: d(0, 0, 1) },
  h: { scale: 3600, dims: d(0, 0, 1) },
  eV: { scale: 1.602176634e-19, dims: d(2, 1, -2) },
  rad: { scale: 1, dims: d() },
};

const PREFIXES: Record<string, number> = {
  G: 1e9,
  M: 1e6,
  k: 1e3,
  c: 1e-2,
  m: 1e-3,
  µ: 1e-6,
  u: 1e-6,
  n: 1e-9,
  p: 1e-12,
};

/** Units that take no prefix here, to avoid misreading (min, h, mol...). */
const NO_PREFIX = new Set(['min', 'h', 'mol', 'cd', 'rad']);

function lookup(symbol: string): Unit | null {
  if (UNITS[symbol]) return UNITS[symbol]!;
  for (const [p, f] of Object.entries(PREFIXES)) {
    if (symbol.startsWith(p) && symbol.length > p.length) {
      const base = symbol.slice(p.length);
      const u = UNITS[base];
      if (u && !NO_PREFIX.has(base)) return { scale: u.scale * f, dims: u.dims };
    }
  }
  return null;
}

const mul = (a: Unit, b: Unit, sign = 1): Unit => ({ scale: a.scale * Math.pow(b.scale, sign), dims: a.dims.map((x, i) => x + sign * b.dims[i]!) as Dims });
const pow = (a: Unit, n: number): Unit => ({ scale: Math.pow(a.scale, n), dims: a.dims.map((x) => x * n) as Dims });

export type UnitParse = { ok: true; unit: Unit } | { ok: false; error: string };

/**
 * Grammar: term (('*' | '·' | ' ' | '/') term)*, term = symbol ('^' int)? or
 * '(' expr ')' ('^' int)?. Everything after a '/' divides only the next term.
 * "1" stands for a dimensionless quantity.
 */
export function parseUnit(source: string): UnitParse {
  const src = source.replace(/\s+/g, ' ').trim();
  if (!src || src === '1') return { ok: true, unit: { scale: 1, dims: d() } };
  let i = 0;
  const peek = () => src[i];
  const skipSpace = () => {
    while (src[i] === ' ') i++;
  };
  const exponent = (): number => {
    skipSpace();
    if (peek() !== '^') {
      const sup = /^[⁻]?[¹²³⁴]/.exec(src.slice(i));
      if (sup) {
        i += sup[0].length;
        const map: Record<string, number> = { '¹': 1, '²': 2, '³': 3, '⁴': 4 };
        return (sup[0].startsWith('⁻') ? -1 : 1) * map[sup[0].slice(-1)]!;
      }
      return 1;
    }
    i++;
    skipSpace();
    const m = /^-?\d+/.exec(src.slice(i));
    if (!m) throw new Error('Expected a whole-number power after ^');
    i += m[0].length;
    return Number(m[0]);
  };
  const term = (): Unit => {
    skipSpace();
    if (peek() === '(') {
      i++;
      const inner = expr();
      skipSpace();
      if (peek() !== ')') throw new Error('Missing )');
      i++;
      return pow(inner, exponent());
    }
    const m = /^[A-Za-zµΩ]+/.exec(src.slice(i));
    if (!m) throw new Error(`Unexpected "${peek() ?? ''}"`);
    i += m[0].length;
    const u = lookup(m[0]);
    if (!u) throw new Error(`Unknown unit "${m[0]}"`);
    return pow(u, exponent());
  };
  const expr = (): Unit => {
    let acc = term();
    for (;;) {
      skipSpace();
      const c = peek();
      if (c === undefined || c === ')') return acc;
      if (c === '/') {
        i++;
        acc = mul(acc, term(), -1);
      } else if (c === '*' || c === '·' || c === '.') {
        i++;
        acc = mul(acc, term());
      } else acc = mul(acc, term());
    }
  };
  try {
    const unit = expr();
    if (i < src.length) throw new Error('Unexpected ")"');
    return { ok: true, unit };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function formatDims(dims: Dims): string {
  const parts = BASE.map((b, i) => [b, dims[i]!] as const).filter(([, n]) => n !== 0);
  if (!parts.length) return 'dimensionless';
  return parts.map(([b, n]) => (n === 1 ? b : `${b}^${n}`)).join(' ');
}

export type UnitComparison =
  | { ok: false; error: string }
  | { ok: true; same: true; factor: number; dims: string }
  | { ok: true; same: false; a: string; b: string };

/** Whether two units measure the same thing, and how many of b make one a. */
export function compareUnits(a: string, b: string): UnitComparison {
  const pa = parseUnit(a);
  if (!pa.ok) return { ok: false, error: `First unit: ${pa.error}` };
  const pb = parseUnit(b);
  if (!pb.ok) return { ok: false, error: `Second unit: ${pb.error}` };
  const same = pa.unit.dims.every((x, i) => Math.abs(x - pb.unit.dims[i]!) < 1e-9);
  if (!same) return { ok: true, same: false, a: formatDims(pa.unit.dims), b: formatDims(pb.unit.dims) };
  return { ok: true, same: true, factor: pa.unit.scale / pb.unit.scale, dims: formatDims(pa.unit.dims) };
}
