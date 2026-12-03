/**
 * Boolean logic: gates, expressions, truth tables and a few ideal sequential
 * circuits. Ideal means zero propagation delay, no metastability and clean
 * edges; real flip-flops have setup and hold times that are not modelled.
 */

export type Bit = 0 | 1;
const bit = (v: boolean): Bit => (v ? 1 : 0);

export const gates = {
  AND: (a: Bit, b: Bit): Bit => bit(a === 1 && b === 1),
  OR: (a: Bit, b: Bit): Bit => bit(a === 1 || b === 1),
  XOR: (a: Bit, b: Bit): Bit => bit(a !== b),
  NAND: (a: Bit, b: Bit): Bit => bit(!(a === 1 && b === 1)),
  NOR: (a: Bit, b: Bit): Bit => bit(!(a === 1 || b === 1)),
  NOT: (a: Bit): Bit => bit(a === 0),
} as const;

export type BinaryGate = 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR';

export type LogicNode =
  | { kind: 'const'; value: Bit }
  | { kind: 'var'; name: string }
  | { kind: 'not'; arg: LogicNode }
  | { kind: 'gate'; gate: BinaryGate; left: LogicNode; right: LogicNode };

export type LogicParse =
  | { ok: true; ast: LogicNode; variables: string[] }
  | { ok: false; error: { message: string; position: number } };

export const MAX_LOGIC_VARIABLES = 6;

type LTok = { t: 'name' | 'kw' | 'op' | 'const' | 'end'; v: string; pos: number };

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'XOR', 'NAND', 'NOR']);
const SYMBOLS: Record<string, string> = { '&': 'AND', '*': 'AND', '|': 'OR', '+': 'OR', '^': 'XOR', '!': 'NOT', '~': 'NOT', '(': '(', ')': ')' };

class LogicFailure extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
  }
}

function lex(src: string): LTok[] {
  const out: LTok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '0' || ch === '1') {
      out.push({ t: 'const', v: ch, pos: i++ });
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      const m = /^[A-Za-z][A-Za-z0-9_]*/.exec(src.slice(i))!;
      const up = m[0].toUpperCase();
      out.push(KEYWORDS.has(up) ? { t: 'kw', v: up, pos: i } : { t: 'name', v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (ch === "'") {
      out.push({ t: 'op', v: "'", pos: i++ });
      continue;
    }
    const s = SYMBOLS[ch];
    if (!s) throw new LogicFailure(`Unexpected character '${ch}' at position ${i + 1}`, i);
    out.push(s === '(' || s === ')' ? { t: 'op', v: s, pos: i } : { t: 'kw', v: s, pos: i });
    i++;
  }
  out.push({ t: 'end', v: '', pos: src.length });
  return out;
}

/**
 * Precedence, highest first: NOT (prefix NOT/!/~ or postfix '), then
 * AND/NAND, then XOR, then OR/NOR. Binary operators are left associative, so
 * A NAND B NAND C = (A NAND B) NAND C.
 */
export function parseLogic(src: string): LogicParse {
  try {
    const toks = lex(src);
    let i = 0;
    const peek = () => toks[i]!;
    const isKw = (...k: string[]) => peek().t === 'kw' && k.includes(peek().v);
    const describe = (t: LTok) => (t.t === 'end' ? 'end of expression' : `'${t.v}'`);

    const binary = (ops: BinaryGate[], next: () => LogicNode) => (): LogicNode => {
      let left = next();
      while (isKw(...ops)) {
        const gate = toks[i++]!.v as BinaryGate;
        left = { kind: 'gate', gate, left, right: next() };
      }
      return left;
    };
    const unary = (): LogicNode => {
      if (isKw('NOT')) {
        i++;
        return { kind: 'not', arg: unary() };
      }
      let node = atom();
      while (peek().t === 'op' && peek().v === "'") {
        i++;
        node = { kind: 'not', arg: node };
      }
      return node;
    };
    const atom = (): LogicNode => {
      const t = toks[i++]!;
      if (t.t === 'const') return { kind: 'const', value: t.v === '1' ? 1 : 0 };
      if (t.t === 'name') return { kind: 'var', name: t.v };
      if (t.t === 'op' && t.v === '(') {
        const inner = or();
        const close = toks[i++]!;
        if (close.t !== 'op' || close.v !== ')') throw new LogicFailure(`Expected ')' but found ${describe(close)} at position ${close.pos + 1}`, close.pos);
        return inner;
      }
      throw new LogicFailure(`Unexpected ${describe(t)} at position ${t.pos + 1}`, t.pos);
    };
    const and = binary(['AND', 'NAND'], unary);
    const xor = binary(['XOR'], and);
    const or = binary(['OR', 'NOR'], xor);

    if (peek().t === 'end') throw new LogicFailure('Expression is empty', 0);
    const ast = or();
    if (peek().t !== 'end') throw new LogicFailure(`Unexpected ${describe(peek())} at position ${peek().pos + 1}`, peek().pos);
    const vars = new Set<string>();
    const walk = (n: LogicNode) => {
      if (n.kind === 'var') vars.add(n.name);
      else if (n.kind === 'not') walk(n.arg);
      else if (n.kind === 'gate') {
        walk(n.left);
        walk(n.right);
      }
    };
    walk(ast);
    const variables = [...vars].sort();
    if (variables.length > MAX_LOGIC_VARIABLES) {
      throw new LogicFailure(`At most ${MAX_LOGIC_VARIABLES} inputs (found ${variables.length})`, 0);
    }
    return { ok: true, ast, variables };
  } catch (e) {
    if (e instanceof LogicFailure) return { ok: false, error: { message: e.message, position: e.position } };
    throw e;
  }
}

export function evaluateLogic(node: LogicNode, inputs: Readonly<Record<string, Bit>>): Bit {
  switch (node.kind) {
    case 'const':
      return node.value;
    case 'var':
      return inputs[node.name] ?? 0;
    case 'not':
      return gates.NOT(evaluateLogic(node.arg, inputs));
    case 'gate':
      return gates[node.gate](evaluateLogic(node.left, inputs), evaluateLogic(node.right, inputs));
  }
}

export type TruthTable = {
  variables: string[];
  /** rows[r] = input bits (in `variables` order) followed by the output. */
  rows: { inputs: Bit[]; output: Bit }[];
  /** Row indices where the output is 1. */
  minterms: number[];
};

/** Rows in binary counting order, first variable as the most significant bit. */
export function truthTable(src: string): TruthTable {
  const p = parseLogic(src);
  if (!p.ok) throw new Error(p.error.message);
  const n = p.variables.length;
  const rows: TruthTable['rows'] = [];
  const minterms: number[] = [];
  for (let r = 0; r < 1 << n; r++) {
    const inputs: Bit[] = [];
    const env: Record<string, Bit> = {};
    p.variables.forEach((v, j) => {
      const b = ((r >> (n - 1 - j)) & 1) as Bit;
      inputs.push(b);
      env[v] = b;
    });
    const output = evaluateLogic(p.ast, env);
    if (output) minterms.push(r);
    rows.push({ inputs, output });
  }
  return { variables: p.variables, rows, minterms };
}

/** Sum of products from minterms, e.g. "A'B + AB'"; "0" or "1" for constants. */
export function sumOfProducts(table: TruthTable): string {
  if (table.minterms.length === 0) return '0';
  if (table.minterms.length === table.rows.length) return '1';
  return table.minterms
    .map((r) => table.rows[r]!.inputs.map((b, j) => `${table.variables[j]}${b ? '' : "'"}`).join(''))
    .join(' + ');
}

// ---- Sequential circuits -------------------------------------------------------------

export type SrState = { q: Bit; qBar: Bit; invalid: boolean };

/**
 * NOR SR latch, level sensitive. S = R = 1 forces Q = Q' = 0, which is
 * flagged invalid: releasing both together races in real hardware.
 */
export function srLatchStep(state: SrState, s: Bit, r: Bit): SrState {
  if (s && r) return { q: 0, qBar: 0, invalid: true };
  if (s) return { q: 1, qBar: 0, invalid: false };
  if (r) return { q: 0, qBar: 1, invalid: false };
  // Hold. After S = R = 1 the held state stays flagged: the real outcome is a race.
  return state;
}

export type DffState = { q: Bit; clk: Bit };

/** Positive edge triggered D flip-flop: Q takes D only on a 0 to 1 clock edge. */
export function dFlipFlopStep(state: DffState, d: Bit, clk: Bit): DffState {
  const rising = state.clk === 0 && clk === 1;
  return { q: rising ? d : state.q, clk };
}

/** n-bit binary counter clocked once per call; wraps modulo 2^bits. */
export function counterStep(count: number, bits: number, direction: 'up' | 'down' = 'up'): number {
  const mod = 1 << bits;
  return (((count + (direction === 'up' ? 1 : -1)) % mod) + mod) % mod;
}

export function toBits(value: number, bits: number): Bit[] {
  const out: Bit[] = [];
  for (let j = bits - 1; j >= 0; j--) out.push(((value >> j) & 1) as Bit);
  return out;
}

// ---- Finite state machines ---------------------------------------------------------

export type MooreMachine = {
  states: string[];
  start: string;
  /** transitions[state][input] = next state. */
  transitions: Record<string, Record<string, string>>;
  outputs: Record<string, Bit>;
  alphabet: string[];
};

/** Overlapping "101" sequence detector; output is 1 in the state after a match. */
export const DETECT_101: MooreMachine = {
  states: ['S0', 'S1', 'S10', 'S101'],
  start: 'S0',
  alphabet: ['0', '1'],
  transitions: {
    S0: { '0': 'S0', '1': 'S1' },
    S1: { '0': 'S10', '1': 'S1' },
    S10: { '0': 'S0', '1': 'S101' },
    S101: { '0': 'S10', '1': 'S1' },
  },
  outputs: { S0: 0, S1: 0, S10: 0, S101: 1 },
};

export type FsmStep = { input: string; from: string; to: string; output: Bit };

export function runFsm(machine: MooreMachine, inputs: readonly string[]): FsmStep[] {
  let state = machine.start;
  const out: FsmStep[] = [];
  for (const input of inputs) {
    const to = machine.transitions[state]?.[input];
    if (to == null) throw new Error(`No transition from ${state} on '${input}'`);
    out.push({ input, from: state, to, output: machine.outputs[to] ?? 0 });
    state = to;
  }
  return out;
}
