import { seededRandom } from './random';

/**
 * Safe expression engine for real-valued maths.
 *
 * Source text is tokenised, parsed by recursive descent into an AST and
 * compiled into plain closures. Nothing is ever passed to eval or Function,
 * and only the functions and constants listed below can be called, so an
 * expression from a student, a file or an AI can only compute a number.
 *
 * Grammar (lowest to highest precedence):
 *   sum      := product (('+' | '-') product)*
 *   product  := unary (('*' | '/') unary | implicit power)*
 *   unary    := ('-' | '+') unary | power
 *   power    := primary ('^' unary)?          right associative: 2^3^2 = 2^9
 *   primary  := number | name | name '(' args ')' | function power | '(' sum ')'
 *
 * Conventions: -x^2 = -(x^2); implicit multiplication binds like '*', so
 * 2x^2 = 2(x^2) and 1/2x = (1/2)x; a function without brackets takes the
 * next power, so sin x^2 = sin(x^2) and sin 2x = sin(2)x.
 */

export type ExprNode =
  | { kind: 'num'; value: number; pos: number; name?: string }
  | { kind: 'var'; name: string; pos: number }
  | { kind: 'neg'; arg: ExprNode; pos: number }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: ExprNode; right: ExprNode; pos: number }
  | { kind: 'call'; fn: FunctionName; args: ExprNode[]; pos: number };

export type ExprError = { message: string; position: number };

export type Scope = Readonly<Record<string, number>>;
export type CompiledFn = (scope: Scope) => number;

export type ParsedExpression = {
  source: string;
  ast: ExprNode;
  /** Variables the expression reads, sorted. */
  variables: string[];
  evaluate: CompiledFn;
};

export type ParseResult = { ok: true; value: ParsedExpression } | { ok: false; error: ExprError };

export const MAX_EXPRESSION_LENGTH = 240;
const MAX_DEPTH = 64;

const FUNCTIONS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  min: Math.min,
  max: Math.max,
} as const;

export type FunctionName = keyof typeof FUNCTIONS;
export const FUNCTION_NAMES = Object.keys(FUNCTIONS) as FunctionName[];
const VARIADIC: ReadonlySet<string> = new Set(['min', 'max']);
const ALIASES: Readonly<Record<string, FunctionName>> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan' };

export const CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI, e: Math.E };

function isFunctionName(name: string): name is FunctionName {
  return Object.prototype.hasOwnProperty.call(FUNCTIONS, name);
}

// ---- Tokeniser ---------------------------------------------------------------

type Token =
  | { t: 'num'; value: number; pos: number; text: string }
  | { t: 'name'; name: string; pos: number }
  | { t: 'op'; op: '+' | '-' | '*' | '/' | '^' | '(' | ')' | ','; pos: number }
  | { t: 'end'; pos: number };

class ParseFailure extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
  }
}

const OP_CHARS: Readonly<Record<string, '+' | '-' | '*' | '/' | '^' | '(' | ')' | ','>> = {
  '+': '+',
  '-': '-',
  '−': '-',
  '*': '*',
  '×': '*',
  '·': '*',
  '/': '/',
  '÷': '/',
  '^': '^',
  '(': '(',
  ')': ')',
  '[': '(',
  ']': ')',
  ',': ',',
};

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ParseFailure(`Unexpected '.' at position ${i + 1}`, i);
      const text = m[0];
      const value = Number(text);
      if (!Number.isFinite(value)) throw new ParseFailure(`Number too large at position ${i + 1}`, i);
      out.push({ t: 'num', value, pos: i, text });
      i += text.length;
      continue;
    }
    if (ch === 'π') {
      out.push({ t: 'name', name: 'pi', pos: i });
      i++;
      continue;
    }
    if (ch === 'θ') {
      out.push({ t: 'name', name: 'theta', pos: i });
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: 'name', name: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (ch === '*' && src[i + 1] === '*') {
      out.push({ t: 'op', op: '^', pos: i });
      i += 2;
      continue;
    }
    const op = OP_CHARS[ch];
    if (op) {
      out.push({ t: 'op', op, pos: i });
      i++;
      continue;
    }
    throw new ParseFailure(`Unexpected character '${ch}' at position ${i + 1}`, i);
  }
  out.push({ t: 'end', pos: src.length });
  return out;
}

/**
 * Splits a run of letters such as "xy" or "pix" into known names (longest
 * match first). Returns null when the run cannot be split completely.
 */
function splitName(name: string, known: ReadonlySet<string>): string[] | null {
  const parts: string[] = [];
  let rest = name;
  while (rest.length) {
    let found = '';
    for (let len = rest.length; len > 0; len--) {
      const head = rest.slice(0, len);
      if (known.has(head)) {
        found = head;
        break;
      }
    }
    if (!found) return null;
    parts.push(found);
    rest = rest.slice(found.length);
  }
  return parts;
}

function resolveNames(tokens: Token[], variables: readonly string[] | undefined): Token[] {
  if (!variables) return tokens;
  const known = new Set<string>([...variables, ...FUNCTION_NAMES, ...Object.keys(ALIASES), ...Object.keys(CONSTANTS)]);
  const out: Token[] = [];
  for (const tok of tokens) {
    if (tok.t !== 'name' || known.has(tok.name)) {
      out.push(tok);
      continue;
    }
    const parts = splitName(tok.name, known);
    if (!parts) {
      const list = variables.length ? ` Variables here: ${variables.join(', ')}.` : '';
      throw new ParseFailure(`Unknown name '${tok.name}' at position ${tok.pos + 1}.${list}`, tok.pos);
    }
    let offset = 0;
    for (const p of parts) {
      out.push({ t: 'name', name: p, pos: tok.pos + offset });
      offset += p.length;
    }
  }
  return out;
}

// ---- Parser ------------------------------------------------------------------

class Parser {
  private i = 0;
  private depth = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.i]!;
  }
  private next(): Token {
    return this.tokens[this.i++]!;
  }
  private isOp(op: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.op === op;
  }
  private describe(t: Token): string {
    if (t.t === 'end') return 'end of expression';
    if (t.t === 'num') return `'${t.text}'`;
    if (t.t === 'name') return `'${t.name}'`;
    return `'${t.op}'`;
  }
  private fail(t: Token, expected?: string): never {
    const what = this.describe(t);
    const msg = expected
      ? `Expected ${expected} but found ${what} at position ${t.pos + 1}`
      : `Unexpected ${what} at position ${t.pos + 1}`;
    throw new ParseFailure(msg, t.pos);
  }
  private enter(pos: number): void {
    if (++this.depth > MAX_DEPTH) throw new ParseFailure(`Expression is nested too deeply at position ${pos + 1}`, pos);
  }
  private leave(): void {
    this.depth--;
  }

  parse(): ExprNode {
    if (this.peek().t === 'end') throw new ParseFailure('Expression is empty', 0);
    const node = this.sum();
    const t = this.peek();
    if (t.t !== 'end') {
      if (t.t === 'op' && t.op === ')') throw new ParseFailure(`Unmatched ')' at position ${t.pos + 1}`, t.pos);
      this.fail(t);
    }
    return node;
  }

  private sum(): ExprNode {
    let left = this.product();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && (t.op === '+' || t.op === '-')) {
        this.next();
        const right = this.product();
        left = { kind: 'bin', op: t.op, left, right, pos: t.pos };
      } else return left;
    }
  }

  private startsPrimary(t: Token): boolean {
    return t.t === 'num' || t.t === 'name' || (t.t === 'op' && t.op === '(');
  }

  private product(): ExprNode {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && (t.op === '*' || t.op === '/')) {
        this.next();
        const right = this.unary();
        left = { kind: 'bin', op: t.op, left, right, pos: t.pos };
      } else if (this.startsPrimary(t)) {
        const right = this.power();
        left = { kind: 'bin', op: '*', left, right, pos: t.pos };
      } else return left;
    }
  }

  private unary(): ExprNode {
    const t = this.peek();
    if (t.t === 'op' && (t.op === '-' || t.op === '+')) {
      this.next();
      this.enter(t.pos);
      const arg = this.unary();
      this.leave();
      return t.op === '-' ? { kind: 'neg', arg, pos: t.pos } : arg;
    }
    return this.power();
  }

  private power(): ExprNode {
    const base = this.primary();
    const t = this.peek();
    if (t.t === 'op' && t.op === '^') {
      this.next();
      this.enter(t.pos);
      const exponent = this.unary();
      this.leave();
      return { kind: 'bin', op: '^', left: base, right: exponent, pos: t.pos };
    }
    return base;
  }

  private primary(): ExprNode {
    const t = this.next();
    if (t.t === 'num') return { kind: 'num', value: t.value, pos: t.pos };
    if (t.t === 'op' && t.op === '(') {
      this.enter(t.pos);
      const inner = this.sum();
      this.leave();
      if (!this.isOp(')')) this.fail(this.peek(), "')'");
      this.next();
      return inner;
    }
    if (t.t === 'name') {
      const fname = Object.prototype.hasOwnProperty.call(ALIASES, t.name) ? ALIASES[t.name]! : t.name;
      if (isFunctionName(fname)) return this.call(fname, t.pos);
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, t.name)) {
        return { kind: 'num', value: CONSTANTS[t.name]!, pos: t.pos, name: t.name };
      }
      return { kind: 'var', name: t.name, pos: t.pos };
    }
    if (t.t === 'end') throw new ParseFailure(`Expression ends early at position ${t.pos + 1}`, t.pos);
    this.fail(t);
  }

  private call(fn: FunctionName, pos: number): ExprNode {
    this.enter(pos);
    let args: ExprNode[];
    if (this.isOp('(')) {
      this.next();
      args = [this.sum()];
      while (this.isOp(',')) {
        this.next();
        args.push(this.sum());
      }
      if (!this.isOp(')')) this.fail(this.peek(), `')' to close ${fn}(`);
      this.next();
    } else {
      if (!this.startsPrimary(this.peek())) this.fail(this.peek(), `an argument for ${fn}`);
      args = [this.power()];
    }
    this.leave();
    if (!VARIADIC.has(fn) && args.length !== 1) {
      throw new ParseFailure(`${fn} takes one argument, got ${args.length} (position ${pos + 1})`, pos);
    }
    return { kind: 'call', fn, args, pos };
  }
}

// ---- Compilation -------------------------------------------------------------

function compileNode(node: ExprNode): CompiledFn {
  switch (node.kind) {
    case 'num': {
      const v = node.value;
      return () => v;
    }
    case 'var': {
      const name = node.name;
      return (s) => {
        const v = s[name];
        // typeof guards against inherited properties such as 'constructor'.
        return typeof v === 'number' ? v : NaN;
      };
    }
    case 'neg': {
      const a = compileNode(node.arg);
      return (s) => -a(s);
    }
    case 'bin': {
      const l = compileNode(node.left);
      const r = compileNode(node.right);
      switch (node.op) {
        case '+':
          return (s) => l(s) + r(s);
        case '-':
          return (s) => l(s) - r(s);
        case '*':
          return (s) => l(s) * r(s);
        case '/':
          return (s) => l(s) / r(s);
        case '^':
          return (s) => Math.pow(l(s), r(s));
      }
      break;
    }
    case 'call': {
      const f = FUNCTIONS[node.fn] as (...xs: number[]) => number;
      if (node.args.length === 1) {
        const a = compileNode(node.args[0]!);
        return (s) => f(a(s));
      }
      const args = node.args.map(compileNode);
      return (s) => f(...args.map((a) => a(s)));
    }
  }
  throw new Error('unreachable');
}

function collectVariables(node: ExprNode, into: Set<string>): void {
  switch (node.kind) {
    case 'var':
      into.add(node.name);
      return;
    case 'neg':
      collectVariables(node.arg, into);
      return;
    case 'bin':
      collectVariables(node.left, into);
      collectVariables(node.right, into);
      return;
    case 'call':
      for (const a of node.args) collectVariables(a, into);
      return;
    default:
      return;
  }
}

/**
 * Parses and compiles an expression. With `variables`, any other name is an
 * error, and runs of letters are split into known names ("xy" = x*y).
 */
export function parseExpression(source: string, options: { variables?: readonly string[] } = {}): ParseResult {
  if (source.length > MAX_EXPRESSION_LENGTH) {
    return { ok: false, error: { message: `Expression is longer than ${MAX_EXPRESSION_LENGTH} characters`, position: MAX_EXPRESSION_LENGTH } };
  }
  try {
    const tokens = resolveNames(tokenize(source), options.variables);
    const ast = new Parser(tokens).parse();
    const vars = new Set<string>();
    collectVariables(ast, vars);
    return { ok: true, value: { source, ast, variables: [...vars].sort(), evaluate: compileNode(ast) } };
  } catch (e) {
    if (e instanceof ParseFailure) return { ok: false, error: { message: e.message, position: e.position } };
    throw e;
  }
}

/** Compiles or throws an Error carrying the parse message. */
export function compileExpression(source: string, variables?: readonly string[]): CompiledFn {
  const r = parseExpression(source, { variables });
  if (!r.ok) throw new Error(r.error.message);
  return r.value.evaluate;
}

/** Evaluates once; NaN for domain errors (sqrt(-1)), +-Infinity for division by zero. */
export function evaluateExpression(source: string, scope: Scope = {}): number {
  return compileExpression(source)(scope);
}

/** Back to text with explicit brackets; used for display and debugging. */
export function formatAst(node: ExprNode): string {
  switch (node.kind) {
    case 'num':
      return node.name ?? String(node.value);
    case 'var':
      return node.name;
    case 'neg':
      return `-(${formatAst(node.arg)})`;
    case 'bin':
      return `(${formatAst(node.left)} ${node.op} ${formatAst(node.right)})`;
    case 'call':
      return `${node.fn}(${node.args.map(formatAst).join(', ')})`;
  }
}

// ---- Numerical calculus -------------------------------------------------------

/**
 * Five-point central difference. Error is O(h^4) for smooth functions; near a
 * kink or discontinuity the result is meaningless, as with any numeric rule.
 */
export function derivative(f: (x: number) => number, x: number, h = 1e-3 * Math.max(1, Math.abs(x))): number {
  return (-f(x + 2 * h) + 8 * f(x + h) - 8 * f(x - h) + f(x - 2 * h)) / (12 * h);
}

/** Composite Simpson's rule with `n` (rounded up to even) sub-intervals. */
export function simpson(f: (x: number) => number, a: number, b: number, n = 256): number {
  if (a === b) return 0;
  const m = Math.max(2, n + (n % 2));
  const h = (b - a) / m;
  let sum = f(a) + f(b);
  for (let i = 1; i < m; i++) sum += (i % 2 ? 4 : 2) * f(a + i * h);
  return (sum * h) / 3;
}

// ---- Numeric equivalence ------------------------------------------------------

export type EquivalenceResult = {
  /**
   * 'agree': equal at every point where both are defined (evidence, not a proof);
   * 'differ': a counterexample was found;
   * 'undetermined': too few points where both are defined.
   */
  status: 'agree' | 'differ' | 'undetermined';
  /** Points where both expressions were compared. */
  tested: number;
  /** Points skipped because neither expression is defined there. */
  skipped: number;
  counterexample?: { point: Record<string, number>; a: number; b: number };
};

/**
 * Compares two expressions at seeded random points. A point where only one
 * side is defined counts as a difference (sqrt(x)^2 and x differ for x < 0).
 */
export function checkEquivalence(
  a: string,
  b: string,
  options: {
    variables?: readonly string[];
    samples?: number;
    seed?: number;
    range?: readonly [number, number];
    relTol?: number;
    absTol?: number;
  } = {},
): EquivalenceResult {
  const { samples = 64, seed = 7, range = [-10, 10], relTol = 1e-8, absTol = 1e-10 } = options;
  const pa = parseExpression(a, { variables: options.variables });
  const pb = parseExpression(b, { variables: options.variables });
  if (!pa.ok) throw new Error(`First expression: ${pa.error.message}`);
  if (!pb.ok) throw new Error(`Second expression: ${pb.error.message}`);
  const names = [...new Set([...pa.value.variables, ...pb.value.variables])].sort();
  const rnd = seededRandom(seed);
  let tested = 0;
  let skipped = 0;
  for (let k = 0; k < samples; k++) {
    const point: Record<string, number> = {};
    for (const n of names) point[n] = range[0] + rnd() * (range[1] - range[0]);
    const va = pa.value.evaluate(point);
    const vb = pb.value.evaluate(point);
    const fa = Number.isFinite(va);
    const fb = Number.isFinite(vb);
    if (!fa && !fb) {
      skipped++;
      continue;
    }
    tested++;
    const same = fa && fb && Math.abs(va - vb) <= absTol + relTol * Math.max(Math.abs(va), Math.abs(vb));
    if (!same) return { status: 'differ', tested, skipped, counterexample: { point, a: va, b: vb } };
  }
  return { status: tested >= Math.min(8, samples) ? 'agree' : 'undetermined', tested, skipped };
}

export function describeEquivalence(r: EquivalenceResult): string {
  if (r.status === 'agree') {
    return `Equal on ${r.tested} sampled point${r.tested === 1 ? '' : 's'}. Strong evidence, not a proof.`;
  }
  if (r.status === 'undetermined') return `Only ${r.tested} sampled points were defined for both; no conclusion.`;
  const c = r.counterexample!;
  const at = Object.entries(c.point)
    .map(([k, v]) => `${k} = ${v.toPrecision(4)}`)
    .join(', ');
  const show = (v: number) => (Number.isFinite(v) ? v.toPrecision(6) : 'undefined');
  return `Different at ${at || 'every point'}: ${show(c.a)} vs ${show(c.b)}.`;
}
