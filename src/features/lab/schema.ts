import { CONSTANTS, FUNCTION_NAMES, MAX_EXPRESSION_LENGTH, parseExpression } from './engines/expression';
import { parseLogic } from './engines/logic';
import { MAX_LRU_ACCESSES } from './engines/lru';
import { MAX_ODE_STEPS } from './engines/ode';
import type { CircuitKind } from './engines/physics';
import { MAX_SAMPLES } from './engines/plot';
import { MAX_ARRAY_LENGTH, type ArrayAlgorithm } from './engines/sorting';
import { MAX_OPERATIONS, OPS_BY_KIND, type Operation, type StructureKind, type StructureOp } from './engines/structures';

/**
 * Visualisation schema, version 1.
 *
 * A visualisation is data only: a type, expressions in the safe expression
 * language, slider variables, ranges, labels, optional explanatory steps and
 * sources. `validateVisualization` is the single entry point for anything
 * loaded from storage, typed by a student or proposed by an AI; it rebuilds
 * a clean object field by field (unknown fields are dropped) and only these
 * types have renderers. Nothing in a visualisation is ever executed as code.
 */

export const SCHEMA_VERSION = 1 as const;

export const VISUALIZATION_TYPES = [
  'function-plot',
  'parametric-plot',
  'polar-plot',
  'vector-field',
  'phase-portrait',
  'ode',
  'mass-spring-damper',
  'rlc',
  'logic',
  'sorting',
  'data-structure',
  'lru',
  'matrix-2d',
  'fourier-series',
  'fourier-transform',
  'sampling',
  'taylor',
  'convolution',
  'op-amp',
  'filter',
  'pipeline',
  'cache',
  'paging',
  'heap',
  'graph',
  'hash-table',
  'recursion',
  'dp',
] as const;

export type VisualizationType = (typeof VISUALIZATION_TYPES)[number];

export type Variable = {
  name: string;
  label?: string;
  unit?: string;
  min: number;
  max: number;
  step: number;
  value: number;
};

export type Range = { min: number; max: number };
export type Labels = { x?: string; y?: string; caption?: string };
export type Point2 = [number, number];

type Common = {
  version: 1;
  title: string;
  variables: Variable[];
  labels?: Labels;
  /** Short explanatory walkthrough, shown in order. */
  steps?: string[];
  /** Where the content comes from (textbook section, lecture). */
  sources?: string[];
};

export type FunctionPlotViz = Common & {
  type: 'function-plot';
  /** y = f(x); one to four curves, the first is the highlighted one. */
  expressions: string[];
  ranges: { x: Range; y: Range };
  samples?: number;
};
export type ParametricPlotViz = Common & {
  type: 'parametric-plot';
  expressions: { x: string; y: string };
  ranges: { t: Range; x: Range; y: Range };
  samples?: number;
};
export type PolarPlotViz = Common & {
  type: 'polar-plot';
  expressions: { r: string };
  ranges: { theta: Range; x: Range; y: Range };
  samples?: number;
};
export type VectorFieldViz = Common & {
  type: 'vector-field';
  /** x' = dx(x, y), y' = dy(x, y). */
  expressions: { dx: string; dy: string };
  ranges: { x: Range; y: Range };
  initial: Point2[];
  params: { tEnd: number; h: number };
};
export type PhasePortraitViz = Common & {
  type: 'phase-portrait';
  /** Matrix entries come from variables a, b, c, d: x' = ax + by, y' = cx + dy. */
  ranges: { x: Range; y: Range };
  initial: Point2[];
  params: { tEnd: number; h: number };
};
export type OdeViz = Common & {
  type: 'ode';
  /** y' = dy(t, y); `exact` is an optional closed form y(t) to compare with. */
  expressions: { dy: string; exact?: string };
  ranges: { t: Range; y: Range };
  params: { y0: number; h: number };
};
export type MassSpringDamperViz = Common & {
  type: 'mass-spring-damper';
  /** Variables m, c, k, x0, v0. */
  params: { tEnd: number; h: number };
};
export type RlcViz = Common & {
  type: 'rlc';
  /**
   * Variables R (kilohm), L (henry), C (microfarad), V (volt); L is unused by
   * RC and C by RL. In these units time is in milliseconds and current in
   * milliamps. The time window follows the circuit's own time scale.
   */
  params: { circuit: CircuitKind };
};
export type LogicMode = 'truth-table' | 'sr-latch' | 'd-flip-flop' | 'counter' | 'fsm';
export type LogicViz = Common & {
  type: 'logic';
  params: {
    mode: LogicMode;
    /** Boolean expression for truth tables. */
    expression: string;
    /**
     * Input sequence: SR pairs "10 00 01" for the latch, D bits per clock
     * cycle for the flip-flop, input symbols for the FSM.
     */
    inputs: string;
    bits: number;
    direction: 'up' | 'down';
    pulses: number;
  };
};
export type SortingViz = Common & {
  type: 'sorting';
  params: { algorithm: ArrayAlgorithm; values: number[]; target: number };
};
export type DataStructureViz = Common & {
  type: 'data-structure';
  params: { structure: StructureKind; operations: Operation[] };
};
export type LruViz = Common & {
  type: 'lru';
  params: { capacity: number; accesses: string[] };
};
export type Matrix2dViz = Common & {
  type: 'matrix-2d';
  /** Matrix entries come from variables a, b, c, d. */
  ranges: { x: Range; y: Range };
};

// ---- Signals ---------------------------------------------------------------------------

export const WAVES = ['square', 'sawtooth', 'triangle'] as const;
export type Wave = (typeof WAVES)[number];
export type FourierSeriesViz = Common & {
  type: 'fourier-series';
  /** Variables N (harmonics kept, a whole number) and A (amplitude). One period is 1 s. */
  params: { wave: Wave };
};
export const PULSES = ['rect', 'gaussian', 'exponential', 'tone-burst'] as const;
export type Pulse = (typeof PULSES)[number];
export type FourierTransformViz = Common & {
  type: 'fourier-transform';
  /** Variables w (width or time scale, s) and f0 (carrier of the tone burst, Hz). */
  params: { pulse: Pulse };
};
/** Variables f1, f2 (tone frequencies, Hz), a2 (second tone's amplitude, 0 turns it off) and fs (sample rate, Hz). */
export type SamplingViz = Common & { type: 'sampling' };
export const TAYLOR_FUNCTIONS = ['sin', 'cos', 'exp', 'ln1p', 'geometric'] as const;
export type TaylorFunction = (typeof TAYLOR_FUNCTIONS)[number];
export type TaylorViz = Common & {
  type: 'taylor';
  /** Variables n (degree, whole), a (centre) and x0 (where the error is measured). */
  ranges: { x: Range; y: Range };
  params: { fn: TaylorFunction };
};
export const SIGNAL_SHAPES = ['rect', 'exp', 'triangle'] as const;
export type SignalShape = (typeof SIGNAL_SHAPES)[number];
export type ConvolutionViz = Common & {
  type: 'convolution';
  /** Variables wx and wh (width or time constant of x and h, s) and t0 (where h is slid to). */
  params: { x: SignalShape; h: SignalShape };
};

// ---- Analogue electronics -----------------------------------------------------------------

export const OP_AMP_CONFIGS = ['inverting', 'non-inverting', 'follower', 'summing', 'difference'] as const;
export type OpAmpConfig = (typeof OP_AMP_CONFIGS)[number];
export type OpAmpViz = Common & {
  type: 'op-amp';
  /**
   * Variables Rin and Rf (kilohm), vin (sine amplitude, V), v2 (second input,
   * a DC level in V), vsat (rail, V) and logA (log10 of the open-loop gain).
   */
  params: { config: OpAmpConfig };
};
export const FILTER_KINDS = ['rc-low', 'rc-high', 'rlc-low', 'rlc-high', 'rlc-band', 'rlc-notch'] as const;
export type FilterKind = (typeof FILTER_KINDS)[number];
export type FilterViz = Common & {
  type: 'filter';
  /** Variables R (kilohm), C (nanofarad), L (millihenry, RLC only) and logf (test tone, log10 Hz). */
  params: { kind: FilterKind };
};

// ---- Computer systems ---------------------------------------------------------------------

export const PIPELINE_OPS = ['add', 'sub', 'and', 'or', 'lw', 'sw', 'beq', 'nop'] as const;
export type PipelineOp = (typeof PIPELINE_OPS)[number];
/**
 * One executed instruction (a dynamic trace, so a taken branch is followed
 * by its target). add/sub/and/or: rd = rs op rt. lw: rd = mem[rs].
 * sw: mem[rs] = rt. beq: compares rs and rt; `taken` says how it went.
 * Unused fields are 0. Register 0 is always zero.
 */
export type PipelineInstruction = { op: PipelineOp; rd: number; rs: number; rt: number; taken: boolean };
export type PipelineViz = Common & {
  type: 'pipeline';
  params: { instructions: PipelineInstruction[]; forwarding: boolean };
};
export const CACHE_POLICIES = ['lru', 'fifo'] as const;
export type CachePolicy = (typeof CACHE_POLICIES)[number];
export type CacheViz = Common & {
  type: 'cache';
  /** lines: total blocks; ways: blocks per set (lines = fully associative); addresses are byte addresses. */
  params: { lines: number; blockSize: number; ways: number; policy: CachePolicy; addresses: number[] };
};
export const PAGE_POLICIES = ['fifo', 'lru', 'opt'] as const;
export type PagePolicy = (typeof PAGE_POLICIES)[number];
export type PagingViz = Common & {
  type: 'paging';
  /** addresses are virtual byte addresses. */
  params: { frames: number; pageSize: number; policy: PagePolicy; addresses: number[] };
};
export const FIT_POLICIES = ['first', 'next', 'best', 'worst'] as const;
export type FitPolicy = (typeof FIT_POLICIES)[number];
export type HeapOperation = { op: 'alloc'; name: string; size: number } | { op: 'free'; name: string };
export type HeapViz = Common & {
  type: 'heap';
  params: { size: number; policy: FitPolicy; operations: HeapOperation[] };
};

// ---- Algorithms --------------------------------------------------------------------------

export const GRAPH_ALGORITHMS = ['bfs', 'dfs', 'dijkstra'] as const;
export type GraphAlgorithm = (typeof GRAPH_ALGORITHMS)[number];
export type GraphEdge = { from: string; to: string; weight: number };
export type GraphViz = Common & {
  type: 'graph';
  /** Nodes are drawn on a circle in this order. Weights are used by Dijkstra only. */
  params: { algorithm: GraphAlgorithm; directed: boolean; nodes: string[]; edges: GraphEdge[]; start: string; target: string };
};
export const HASH_SCHEMES = ['chaining', 'linear', 'quadratic'] as const;
export type HashScheme = (typeof HASH_SCHEMES)[number];
export type HashOperation = { op: 'insert' | 'search' | 'delete'; key: number };
export type HashTableViz = Common & {
  type: 'hash-table';
  /** h(k) = k mod size. */
  params: { size: number; scheme: HashScheme; operations: HashOperation[] };
};
export const RECURSIVE_FUNCTIONS = ['factorial', 'fibonacci', 'power', 'hanoi'] as const;
export type RecursiveFunction = (typeof RECURSIVE_FUNCTIONS)[number];
/** Range of n per function, so a call tree stays small enough to draw (at most about 110 calls). */
export const RECURSION_LIMITS: Record<RecursiveFunction, { min: number; max: number }> = {
  factorial: { min: 0, max: 12 },
  fibonacci: { min: 0, max: 9 },
  power: { min: 0, max: 64 },
  hanoi: { min: 1, max: 6 },
};
export type RecursionViz = Common & {
  type: 'recursion';
  /** power computes 2^n by fast exponentiation; memo applies to fibonacci. */
  params: { fn: RecursiveFunction; n: number; memo: boolean };
};
export const DP_PROBLEMS = ['lcs', 'knapsack'] as const;
export type DpProblem = (typeof DP_PROBLEMS)[number];
export type DpViz = Common & {
  type: 'dp';
  /** lcs uses a and b; knapsack uses weights, values and capacity. */
  params: { problem: DpProblem; a: string; b: string; weights: number[]; values: number[]; capacity: number };
};

export type Visualization =
  | FunctionPlotViz
  | ParametricPlotViz
  | PolarPlotViz
  | VectorFieldViz
  | PhasePortraitViz
  | OdeViz
  | MassSpringDamperViz
  | RlcViz
  | LogicViz
  | SortingViz
  | DataStructureViz
  | LruViz
  | Matrix2dViz
  | FourierSeriesViz
  | FourierTransformViz
  | SamplingViz
  | TaylorViz
  | ConvolutionViz
  | OpAmpViz
  | FilterViz
  | PipelineViz
  | CacheViz
  | PagingViz
  | HeapViz
  | GraphViz
  | HashTableViz
  | RecursionViz
  | DpViz;

export type VizOf<T extends VisualizationType> = Extract<Visualization, { type: T }>;

export type ValidationResult = { ok: true; value: Visualization } | { ok: false; errors: string[] };

// ---- Limits -----------------------------------------------------------------------------

export const LIMITS = {
  title: 120,
  label: 80,
  variables: 8,
  steps: 12,
  stepLength: 400,
  sources: 10,
  sourceLength: 200,
  magnitude: 1e6,
  initialPoints: 12,
  functionCurves: 4,
  lruCapacity: 8,
  lruKey: 6,
  value: 999,
  counterBits: 6,
  pulses: 64,
  inputs: 64,
  instructions: 12,
  register: 31,
  cacheLines: 16,
  addresses: 40,
  address: 65535,
  pageFrames: 8,
  heapSize: 1024,
  heapOperations: 30,
  heapName: 4,
  graphNodes: 8,
  graphEdges: 20,
  graphLabel: 3,
  edgeWeight: 99,
  hashSize: 17,
  hashOperations: 30,
  hashKey: 999,
  dpString: 10,
  dpItems: 6,
  dpWeight: 20,
  dpValue: 99,
  dpCapacity: 20,
} as const;

export const BLOCK_SIZES = [4, 8, 16, 32, 64] as const;
export const PAGE_SIZES = [256, 512, 1024, 2048, 4096] as const;
const isPowerOfTwo = (n: number) => Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;

/** Names a slider variable may not take: built-ins and each type's axis variables. */
const RESERVED = new Set<string>([...FUNCTION_NAMES, ...Object.keys(CONSTANTS), 'x', 'y', 't', 'theta']);

/** Variables a type needs, with the smallest allowed slider minimum. */
const REQUIRED_VARIABLES: Partial<Record<VisualizationType, Record<string, { minAtLeast?: number; positive?: boolean }>>> = {
  'phase-portrait': { a: {}, b: {}, c: {}, d: {} },
  'matrix-2d': { a: {}, b: {}, c: {}, d: {} },
  'mass-spring-damper': { m: { positive: true }, c: { minAtLeast: 0 }, k: { positive: true }, x0: {}, v0: {} },
  // L and C depend on the circuit; checked with params.circuit below.
  rlc: { R: { minAtLeast: 0 }, V: {} },
  'fourier-series': { N: { minAtLeast: 1 }, A: { positive: true } },
  'fourier-transform': { w: { positive: true }, f0: { minAtLeast: 0 } },
  sampling: { f1: { minAtLeast: 0 }, f2: { minAtLeast: 0 }, a2: { minAtLeast: 0 }, fs: { positive: true } },
  taylor: { n: { minAtLeast: 0 }, a: {}, x0: {} },
  convolution: { wx: { positive: true }, wh: { positive: true }, t0: {} },
  'op-amp': { Rin: { positive: true }, Rf: { positive: true }, vin: {}, v2: {}, vsat: { positive: true }, logA: { minAtLeast: 1 } },
  // L is needed by the RLC kinds only; checked with params.kind below.
  filter: { R: { positive: true }, C: { positive: true }, logf: {} },
};

/** Variables that must stay whole numbers (integer range, step and value). */
const WHOLE_VARIABLES: Partial<Record<VisualizationType, string[]>> = {
  'fourier-series': ['N'],
  taylor: ['n'],
};

/** Upper bounds on variables whose size drives the amount of work. */
const VARIABLE_MAX: Partial<Record<VisualizationType, Record<string, number>>> = {
  'fourier-series': { N: 200 },
  taylor: { n: 30 },
  'op-amp': { logA: 9 },
};

const AXIS_VARIABLES: Record<VisualizationType, string[]> = {
  'function-plot': ['x'],
  'parametric-plot': ['t'],
  'polar-plot': ['theta'],
  'vector-field': ['x', 'y'],
  'phase-portrait': [],
  ode: ['t', 'y'],
  'mass-spring-damper': [],
  rlc: [],
  logic: [],
  sorting: [],
  'data-structure': [],
  lru: [],
  'matrix-2d': [],
  'fourier-series': [],
  'fourier-transform': [],
  sampling: [],
  taylor: [],
  convolution: [],
  'op-amp': [],
  filter: [],
  pipeline: [],
  cache: [],
  paging: [],
  heap: [],
  graph: [],
  'hash-table': [],
  recursion: [],
  dp: [],
};

// ---- Validator -------------------------------------------------------------------------

type Obj = Record<string, unknown>;

class Checker {
  readonly errors: string[] = [];

  fail(path: string, message: string): undefined {
    this.errors.push(`${path}: ${message}`);
    return undefined;
  }

  obj(v: unknown, path: string): Obj | undefined {
    if (v == null || typeof v !== 'object' || Array.isArray(v)) return this.fail(path, 'must be an object');
    return v as Obj;
  }

  num(v: unknown, path: string, opts: { min?: number; max?: number; int?: boolean } = {}): number | undefined {
    if (typeof v !== 'number' || !Number.isFinite(v)) return this.fail(path, 'must be a finite number');
    if (opts.int && !Number.isInteger(v)) return this.fail(path, 'must be a whole number');
    const lo = opts.min ?? -LIMITS.magnitude;
    const hi = opts.max ?? LIMITS.magnitude;
    if (v < lo || v > hi) return this.fail(path, `must be between ${lo} and ${hi}`);
    return v;
  }

  str(v: unknown, path: string, max: number, opts: { allowEmpty?: boolean } = {}): string | undefined {
    if (typeof v !== 'string') return this.fail(path, 'must be text');
    if (!opts.allowEmpty && !v.trim()) return this.fail(path, 'must not be empty');
    if (v.length > max) return this.fail(path, `must be at most ${max} characters`);
    return v;
  }

  oneOf<T extends string>(v: unknown, path: string, options: readonly T[]): T | undefined {
    if (typeof v !== 'string' || !(options as readonly string[]).includes(v)) {
      return this.fail(path, `must be one of ${options.join(', ')}`);
    }
    return v as T;
  }

  array(v: unknown, path: string, max: number, min = 0): unknown[] | undefined {
    if (!Array.isArray(v)) return this.fail(path, 'must be a list');
    if (v.length > max) return this.fail(path, `must have at most ${max} items`);
    if (v.length < min) return this.fail(path, `must have at least ${min} item${min === 1 ? '' : 's'}`);
    return v;
  }

  range(v: unknown, path: string): Range | undefined {
    const o = this.obj(v, path);
    if (!o) return undefined;
    const min = this.num(o.min, `${path}.min`);
    const max = this.num(o.max, `${path}.max`);
    if (min === undefined || max === undefined) return undefined;
    if (!(max - min > 1e-9)) return this.fail(path, 'max must be greater than min');
    return { min, max };
  }

  expression(v: unknown, path: string, variables: readonly string[]): string | undefined {
    const s = this.str(v, path, MAX_EXPRESSION_LENGTH);
    if (s === undefined) return undefined;
    const r = parseExpression(s, { variables });
    if (!r.ok) return this.fail(path, r.error.message);
    return s;
  }

  bool(v: unknown, path: string): boolean | undefined {
    if (typeof v !== 'boolean') return this.fail(path, 'must be true or false');
    return v;
  }

  /** A list of whole numbers within [min, max]. */
  ints(v: unknown, path: string, maxItems: number, min: number, max: number, minItems = 0): number[] | undefined {
    const list = this.array(v, path, maxItems, minItems);
    if (!list) return undefined;
    const out = list.map((x, i) => this.num(x, `${path}[${i}]`, { min, max, int: true }));
    return out.every((x) => x !== undefined) ? (out as number[]) : undefined;
  }

  point(v: unknown, path: string): Point2 | undefined {
    const a = this.array(v, path, 2, 2);
    if (!a) return undefined;
    const x = this.num(a[0], `${path}[0]`);
    const y = this.num(a[1], `${path}[1]`);
    return x === undefined || y === undefined ? undefined : [x, y];
  }
}

function checkVariables(c: Checker, v: unknown, type: VisualizationType): Variable[] | undefined {
  const list = c.array(v ?? [], 'variables', LIMITS.variables);
  if (!list) return undefined;
  const out: Variable[] = [];
  const seen = new Set<string>();
  const reserved = new Set([...RESERVED].filter((n) => !(REQUIRED_VARIABLES[type] && n in REQUIRED_VARIABLES[type]!)));
  list.forEach((item, i) => {
    const p = `variables[${i}]`;
    const o = c.obj(item, p);
    if (!o) return;
    const name = c.str(o.name, `${p}.name`, 12);
    if (name === undefined) return;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) return void c.fail(`${p}.name`, 'must be letters and digits, starting with a letter');
    if (reserved.has(name)) return void c.fail(`${p}.name`, `'${name}' is reserved`);
    if (seen.has(name)) return void c.fail(`${p}.name`, `'${name}' is defined twice`);
    seen.add(name);
    const min = c.num(o.min, `${p}.min`);
    const max = c.num(o.max, `${p}.max`);
    const step = c.num(o.step, `${p}.step`, { min: 0, max: LIMITS.magnitude });
    const value = c.num(o.value, `${p}.value`);
    if (min === undefined || max === undefined || step === undefined || value === undefined) return;
    if (!(max > min)) return void c.fail(p, 'max must be greater than min');
    if (!(step > 0) || step > max - min) return void c.fail(`${p}.step`, 'must be positive and no larger than the range');
    if (value < min || value > max) return void c.fail(`${p}.value`, `must be within ${min} to ${max}`);
    const label = o.label === undefined ? undefined : c.str(o.label, `${p}.label`, LIMITS.label);
    const unit = o.unit === undefined ? undefined : c.str(o.unit, `${p}.unit`, 12);
    out.push({ name, min, max, step, value, ...(label ? { label } : {}), ...(unit ? { unit } : {}) });
  });
  const required = REQUIRED_VARIABLES[type];
  if (required) {
    for (const [name, rule] of Object.entries(required)) {
      const found = out.find((x) => x.name === name);
      if (!found) {
        c.fail('variables', `${type} needs a variable named ${name}`);
        continue;
      }
      if (rule.positive && !(found.min > 0)) c.fail('variables', `${name} must stay positive (min > 0)`);
      if (rule.minAtLeast != null && found.min < rule.minAtLeast) c.fail('variables', `${name} must not go below ${rule.minAtLeast}`);
    }
  }
  for (const name of WHOLE_VARIABLES[type] ?? []) {
    const found = out.find((x) => x.name === name);
    if (found && ![found.min, found.max, found.step, found.value].every(Number.isInteger)) c.fail('variables', `${name} must be a whole number (integer range and step)`);
  }
  for (const [name, max] of Object.entries(VARIABLE_MAX[type] ?? {})) {
    const found = out.find((x) => x.name === name);
    if (found && found.max > max) c.fail('variables', `${name} must not go above ${max}`);
  }
  return out;
}

function checkSamples(c: Checker, v: unknown): number | undefined {
  if (v === undefined) return undefined;
  return c.num(v, 'samples', { min: 2, max: MAX_SAMPLES, int: true });
}

function checkIntegration(c: Checker, p: Obj): { tEnd: number; h: number } | undefined {
  const tEnd = c.num(p.tEnd, 'params.tEnd', { min: 1e-6, max: 1000 });
  const h = c.num(p.h, 'params.h', { min: 1e-5, max: 10 });
  if (tEnd === undefined || h === undefined) return undefined;
  if (tEnd / h > MAX_ODE_STEPS) return c.fail('params', `tEnd / h must be at most ${MAX_ODE_STEPS} steps`);
  return { tEnd, h };
}

function checkInitial(c: Checker, v: unknown): Point2[] | undefined {
  const list = c.array(v ?? [], 'initial', LIMITS.initialPoints);
  if (!list) return undefined;
  const out: Point2[] = [];
  list.forEach((p, i) => {
    const pt = c.point(p, `initial[${i}]`);
    if (pt) out.push(pt);
  });
  return out;
}

/** Validates untrusted input and returns a clean, typed visualisation. */
export function validateVisualization(input: unknown): ValidationResult {
  const c = new Checker();
  const o = c.obj(input, 'visualisation');
  if (!o) return { ok: false, errors: c.errors };
  if (o.version !== SCHEMA_VERSION) {
    return { ok: false, errors: [`version: unsupported version ${JSON.stringify(o.version)} (this build reads version 1)`] };
  }
  const type = c.oneOf(o.type, 'type', VISUALIZATION_TYPES);
  if (!type) return { ok: false, errors: c.errors };

  const title = c.str(o.title, 'title', LIMITS.title);
  const variables = checkVariables(c, o.variables, type);
  const names = (variables ?? []).map((v) => v.name);
  const scopeNames = [...AXIS_VARIABLES[type], ...names];

  let labels: Labels | undefined;
  if (o.labels !== undefined) {
    const l = c.obj(o.labels, 'labels');
    if (l) {
      labels = {};
      for (const k of ['x', 'y', 'caption'] as const) {
        if (l[k] !== undefined) {
          const s = c.str(l[k], `labels.${k}`, k === 'caption' ? LIMITS.stepLength : LIMITS.label);
          if (s !== undefined) labels[k] = s;
        }
      }
    }
  }
  const textList = (v: unknown, path: string, max: number, len: number): string[] | undefined => {
    if (v === undefined) return undefined;
    const list = c.array(v, path, max);
    if (!list) return undefined;
    const out: string[] = [];
    list.forEach((s, i) => {
      const t = c.str(s, `${path}[${i}]`, len);
      if (t !== undefined) out.push(t);
    });
    return out;
  };
  const steps = textList(o.steps, 'steps', LIMITS.steps, LIMITS.stepLength);
  const sources = textList(o.sources, 'sources', LIMITS.sources, LIMITS.sourceLength);

  const ranges = (keys: readonly string[]): Record<string, Range> | undefined => {
    const r = c.obj(o.ranges, 'ranges');
    if (!r) return undefined;
    const out: Record<string, Range> = {};
    for (const k of keys) {
      const range = c.range(r[k], `ranges.${k}`);
      if (range) out[k] = range;
    }
    return Object.keys(out).length === keys.length ? out : undefined;
  };
  const params = (): Obj => c.obj(o.params, 'params') ?? {};
  const exprs = (): Obj => c.obj(o.expressions, 'expressions') ?? {};

  const common = {
    version: SCHEMA_VERSION,
    title: title ?? '',
    variables: variables ?? [],
    ...(labels ? { labels } : {}),
    ...(steps ? { steps } : {}),
    ...(sources ? { sources } : {}),
  };

  let value: Visualization | undefined;
  switch (type) {
    case 'function-plot': {
      const list = c.array(o.expressions, 'expressions', LIMITS.functionCurves, 1);
      const expressions = (list ?? []).map((e, i) => c.expression(e, `expressions[${i}]`, scopeNames));
      const r = ranges(['x', 'y']);
      const samples = checkSamples(c, o.samples);
      if (list && r && expressions.every((e) => e !== undefined)) {
        value = { ...common, type, expressions: expressions as string[], ranges: { x: r.x!, y: r.y! }, ...(samples ? { samples } : {}) };
      }
      break;
    }
    case 'parametric-plot': {
      const e = exprs();
      const x = c.expression(e.x, 'expressions.x', scopeNames);
      const y = c.expression(e.y, 'expressions.y', scopeNames);
      const r = ranges(['t', 'x', 'y']);
      const samples = checkSamples(c, o.samples);
      if (x && y && r) value = { ...common, type, expressions: { x, y }, ranges: { t: r.t!, x: r.x!, y: r.y! }, ...(samples ? { samples } : {}) };
      break;
    }
    case 'polar-plot': {
      const e = exprs();
      const rExpr = c.expression(e.r, 'expressions.r', scopeNames);
      const r = ranges(['theta', 'x', 'y']);
      const samples = checkSamples(c, o.samples);
      if (rExpr && r) value = { ...common, type, expressions: { r: rExpr }, ranges: { theta: r.theta!, x: r.x!, y: r.y! }, ...(samples ? { samples } : {}) };
      break;
    }
    case 'vector-field': {
      const e = exprs();
      const dx = c.expression(e.dx, 'expressions.dx', scopeNames);
      const dy = c.expression(e.dy, 'expressions.dy', scopeNames);
      const r = ranges(['x', 'y']);
      const initial = checkInitial(c, o.initial);
      const integ = checkIntegration(c, params());
      if (dx && dy && r && initial && integ) value = { ...common, type, expressions: { dx, dy }, ranges: { x: r.x!, y: r.y! }, initial, params: integ };
      break;
    }
    case 'phase-portrait': {
      const r = ranges(['x', 'y']);
      const initial = checkInitial(c, o.initial);
      const integ = checkIntegration(c, params());
      if (r && initial && integ) value = { ...common, type, ranges: { x: r.x!, y: r.y! }, initial, params: integ };
      break;
    }
    case 'ode': {
      const e = exprs();
      const dy = c.expression(e.dy, 'expressions.dy', scopeNames);
      const exact = e.exact === undefined || e.exact === '' ? undefined : c.expression(e.exact, 'expressions.exact', ['t', ...names]);
      const r = ranges(['t', 'y']);
      const p = params();
      const y0 = c.num(p.y0, 'params.y0');
      const h = c.num(p.h, 'params.h', { min: 1e-5, max: 10 });
      if (r && h !== undefined && (r.t!.max - r.t!.min) / h > MAX_ODE_STEPS) c.fail('params.h', `too small for the t range (over ${MAX_ODE_STEPS} steps)`);
      else if (dy && r && y0 !== undefined && h !== undefined && (e.exact === undefined || e.exact === '' || exact)) {
        value = { ...common, type, expressions: { dy, ...(exact ? { exact } : {}) }, ranges: { t: r.t!, y: r.y! }, params: { y0, h } };
      }
      break;
    }
    case 'mass-spring-damper': {
      const integ = checkIntegration(c, params());
      if (integ) value = { ...common, type, params: integ };
      break;
    }
    case 'rlc': {
      const p = params();
      const circuit = c.oneOf(p.circuit, 'params.circuit', ['rc', 'rl', 'rlc'] as const);
      const R = variables?.find((v) => v.name === 'R');
      if (circuit && variables) {
        const needs = circuit === 'rc' ? ['C'] : circuit === 'rl' ? ['L'] : ['L', 'C'];
        for (const name of needs) {
          const found = variables.find((v) => v.name === name);
          if (!found) c.fail('variables', `${circuit.toUpperCase()} needs a variable named ${name}`);
          else if (!(found.min > 0)) c.fail('variables', `${name} must stay positive (min > 0)`);
        }
        if (circuit !== 'rlc' && R && !(R.min > 0)) c.fail('variables', 'R must stay positive for RC and RL circuits');
        if (!c.errors.length) value = { ...common, type, params: { circuit } };
      }
      break;
    }
    case 'logic': {
      const p = params();
      const mode = c.oneOf(p.mode, 'params.mode', ['truth-table', 'sr-latch', 'd-flip-flop', 'counter', 'fsm'] as const);
      const expression = c.str(p.expression ?? '', 'params.expression', MAX_EXPRESSION_LENGTH, { allowEmpty: true });
      const inputs = c.str(p.inputs ?? '', 'params.inputs', LIMITS.inputs * 3, { allowEmpty: true });
      const bits = c.num(p.bits ?? 3, 'params.bits', { min: 1, max: LIMITS.counterBits, int: true });
      const direction = c.oneOf(p.direction ?? 'up', 'params.direction', ['up', 'down'] as const);
      const pulses = c.num(p.pulses ?? 8, 'params.pulses', { min: 1, max: LIMITS.pulses, int: true });
      if (mode === 'truth-table' && expression !== undefined) {
        const r = parseLogic(expression);
        if (!r.ok) c.fail('params.expression', r.error.message);
      }
      // SR inputs are read as pairs ("10 00 01"); an unfinished pair is ignored.
      if (mode !== 'truth-table' && mode !== 'counter' && inputs !== undefined && !/^[01\s]*$/.test(inputs)) {
        c.fail('params.inputs', 'inputs must be 0s, 1s and spaces');
      }
      if (mode && expression !== undefined && inputs !== undefined && bits !== undefined && direction && pulses !== undefined && c.errors.length === 0) {
        value = { ...common, type, params: { mode, expression, inputs, bits, direction, pulses } };
      }
      break;
    }
    case 'sorting': {
      const p = params();
      const algorithm = c.oneOf(p.algorithm, 'params.algorithm', ['bubble', 'insertion', 'merge', 'quick', 'linear-search', 'binary-search'] as const);
      const list = c.array(p.values, 'params.values', MAX_ARRAY_LENGTH, 1);
      const values = (list ?? []).map((v, i) => c.num(v, `params.values[${i}]`, { min: -LIMITS.value, max: LIMITS.value, int: true }));
      const target = c.num(p.target ?? 0, 'params.target', { min: -LIMITS.value, max: LIMITS.value, int: true });
      if (algorithm && list && target !== undefined && values.every((v) => v !== undefined)) {
        value = { ...common, type, params: { algorithm, values: values as number[], target } };
      }
      break;
    }
    case 'data-structure': {
      const p = params();
      const structure = c.oneOf(p.structure, 'params.structure', ['stack', 'queue', 'linked-list', 'bst'] as const);
      const list = c.array(p.operations, 'params.operations', MAX_OPERATIONS);
      const ops: Operation[] = [];
      if (structure && list) {
        list.forEach((item, i) => {
          const path = `params.operations[${i}]`;
          const it = c.obj(item, path);
          if (!it) return;
          const op = c.oneOf<StructureOp>(it.op, `${path}.op`, OPS_BY_KIND[structure]);
          if (!op) return;
          if (op === 'pop' || op === 'dequeue') ops.push({ op });
          else {
            const v = c.num(it.value, `${path}.value`, { min: -LIMITS.value, max: LIMITS.value, int: true });
            if (v !== undefined) ops.push({ op, value: v });
          }
        });
        if (ops.length === list.length) value = { ...common, type, params: { structure, operations: ops } };
      }
      break;
    }
    case 'lru': {
      const p = params();
      const capacity = c.num(p.capacity, 'params.capacity', { min: 1, max: LIMITS.lruCapacity, int: true });
      const list = c.array(p.accesses, 'params.accesses', MAX_LRU_ACCESSES);
      const accesses = (list ?? []).map((k, i) => {
        const s = c.str(k, `params.accesses[${i}]`, LIMITS.lruKey);
        if (s !== undefined && /\s/.test(s)) return c.fail(`params.accesses[${i}]`, 'keys cannot contain spaces');
        return s;
      });
      if (capacity !== undefined && list && accesses.every((a) => a !== undefined)) {
        value = { ...common, type, params: { capacity, accesses: accesses as string[] } };
      }
      break;
    }
    case 'matrix-2d': {
      const r = ranges(['x', 'y']);
      if (r) value = { ...common, type, ranges: { x: r.x!, y: r.y! } };
      break;
    }
    case 'fourier-series': {
      const wave = c.oneOf(params().wave, 'params.wave', WAVES);
      if (wave) value = { ...common, type, params: { wave } };
      break;
    }
    case 'fourier-transform': {
      const pulse = c.oneOf(params().pulse, 'params.pulse', PULSES);
      if (pulse) value = { ...common, type, params: { pulse } };
      break;
    }
    case 'sampling':
      value = { ...common, type };
      break;
    case 'taylor': {
      const r = ranges(['x', 'y']);
      const fn = c.oneOf(params().fn, 'params.fn', TAYLOR_FUNCTIONS);
      if (fn && variables) {
        // The centre and the measuring point must stay where the function is defined.
        for (const name of ['a', 'x0']) {
          const found = variables.find((x) => x.name === name);
          if (!found) continue;
          if (fn === 'ln1p' && !(found.min > -1)) c.fail('variables', `${name} must stay above -1 for ln(1 + x)`);
          if (fn === 'geometric' && !(found.max < 1)) c.fail('variables', `${name} must stay below 1 for 1 / (1 - x)`);
        }
      }
      if (r && fn) value = { ...common, type, ranges: { x: r.x!, y: r.y! }, params: { fn } };
      break;
    }
    case 'convolution': {
      const p = params();
      const x = c.oneOf(p.x, 'params.x', SIGNAL_SHAPES);
      const h = c.oneOf(p.h, 'params.h', SIGNAL_SHAPES);
      if (x && h) value = { ...common, type, params: { x, h } };
      break;
    }
    case 'op-amp': {
      const config = c.oneOf(params().config, 'params.config', OP_AMP_CONFIGS);
      if (config) value = { ...common, type, params: { config } };
      break;
    }
    case 'filter': {
      const kind = c.oneOf(params().kind, 'params.kind', FILTER_KINDS);
      if (kind && variables && kind.startsWith('rlc')) {
        const L = variables.find((x) => x.name === 'L');
        if (!L) c.fail('variables', 'RLC filters need a variable named L');
        else if (!(L.min > 0)) c.fail('variables', 'L must stay positive (min > 0)');
      }
      if (kind) value = { ...common, type, params: { kind } };
      break;
    }
    case 'pipeline': {
      const p = params();
      const list = c.array(p.instructions, 'params.instructions', LIMITS.instructions, 1);
      const forwarding = c.bool(p.forwarding, 'params.forwarding');
      const instructions: PipelineInstruction[] = [];
      (list ?? []).forEach((item, i) => {
        const path = `params.instructions[${i}]`;
        const it = c.obj(item, path);
        if (!it) return;
        const op = c.oneOf(it.op, `${path}.op`, PIPELINE_OPS);
        const reg = (k: 'rd' | 'rs' | 'rt') => c.num(it[k] ?? 0, `${path}.${k}`, { min: 0, max: LIMITS.register, int: true });
        const rd = reg('rd');
        const rs = reg('rs');
        const rt = reg('rt');
        const taken = c.bool(it.taken ?? false, `${path}.taken`);
        if (op && rd !== undefined && rs !== undefined && rt !== undefined && taken !== undefined) instructions.push({ op, rd, rs, rt, taken: op === 'beq' && taken });
      });
      if (list && forwarding !== undefined && instructions.length === list.length) value = { ...common, type, params: { instructions, forwarding } };
      break;
    }
    case 'cache': {
      const p = params();
      const lines = c.num(p.lines, 'params.lines', { min: 1, max: LIMITS.cacheLines, int: true });
      const blockSize = c.num(p.blockSize, 'params.blockSize', { min: 1, max: 64, int: true });
      const ways = c.num(p.ways, 'params.ways', { min: 1, max: LIMITS.cacheLines, int: true });
      const policy = c.oneOf(p.policy, 'params.policy', CACHE_POLICIES);
      const addresses = c.ints(p.addresses, 'params.addresses', LIMITS.addresses, 0, LIMITS.address);
      if (lines !== undefined && !isPowerOfTwo(lines)) c.fail('params.lines', 'must be a power of two');
      if (blockSize !== undefined && !(BLOCK_SIZES as readonly number[]).includes(blockSize)) c.fail('params.blockSize', `must be one of ${BLOCK_SIZES.join(', ')}`);
      if (lines !== undefined && ways !== undefined && (!isPowerOfTwo(ways) || ways > lines)) c.fail('params.ways', 'must be a power of two no larger than lines');
      if (lines !== undefined && blockSize !== undefined && ways !== undefined && policy && addresses && !c.errors.length) {
        value = { ...common, type, params: { lines, blockSize, ways, policy, addresses } };
      }
      break;
    }
    case 'paging': {
      const p = params();
      const frames = c.num(p.frames, 'params.frames', { min: 1, max: LIMITS.pageFrames, int: true });
      const pageSize = c.num(p.pageSize, 'params.pageSize', { min: 1, max: 4096, int: true });
      const policy = c.oneOf(p.policy, 'params.policy', PAGE_POLICIES);
      const addresses = c.ints(p.addresses, 'params.addresses', LIMITS.addresses, 0, LIMITS.address);
      if (pageSize !== undefined && !(PAGE_SIZES as readonly number[]).includes(pageSize)) c.fail('params.pageSize', `must be one of ${PAGE_SIZES.join(', ')}`);
      if (frames !== undefined && pageSize !== undefined && policy && addresses && !c.errors.length) value = { ...common, type, params: { frames, pageSize, policy, addresses } };
      break;
    }
    case 'heap': {
      const p = params();
      const size = c.num(p.size, 'params.size', { min: 16, max: LIMITS.heapSize, int: true });
      const policy = c.oneOf(p.policy, 'params.policy', FIT_POLICIES);
      const list = c.array(p.operations, 'params.operations', LIMITS.heapOperations);
      const operations: HeapOperation[] = [];
      (list ?? []).forEach((item, i) => {
        const path = `params.operations[${i}]`;
        const it = c.obj(item, path);
        if (!it) return;
        const op = c.oneOf(it.op, `${path}.op`, ['alloc', 'free'] as const);
        const name = c.str(it.name, `${path}.name`, LIMITS.heapName);
        if (name !== undefined && !/^[A-Za-z][A-Za-z0-9]*$/.test(name)) return void c.fail(`${path}.name`, 'must be letters and digits, starting with a letter');
        if (op === 'free' && name !== undefined) operations.push({ op, name });
        else if (op === 'alloc' && name !== undefined) {
          const bytes = c.num(it.size, `${path}.size`, { min: 1, max: LIMITS.heapSize, int: true });
          if (bytes !== undefined) operations.push({ op, name, size: bytes });
        }
      });
      if (size !== undefined && policy && list && operations.length === list.length) value = { ...common, type, params: { size, policy, operations } };
      break;
    }
    case 'graph': {
      const p = params();
      const algorithm = c.oneOf(p.algorithm, 'params.algorithm', GRAPH_ALGORITHMS);
      const directed = c.bool(p.directed, 'params.directed');
      const nodeList = c.array(p.nodes, 'params.nodes', LIMITS.graphNodes, 2);
      const nodes: string[] = [];
      (nodeList ?? []).forEach((n, i) => {
        const s = c.str(n, `params.nodes[${i}]`, LIMITS.graphLabel);
        if (s === undefined) return;
        if (!/^[A-Za-z0-9]+$/.test(s)) return void c.fail(`params.nodes[${i}]`, 'must be letters and digits');
        if (nodes.includes(s)) return void c.fail(`params.nodes[${i}]`, `'${s}' is listed twice`);
        nodes.push(s);
      });
      const edgeList = c.array(p.edges, 'params.edges', LIMITS.graphEdges);
      const edges: GraphEdge[] = [];
      const seen = new Set<string>();
      (edgeList ?? []).forEach((item, i) => {
        const path = `params.edges[${i}]`;
        const it = c.obj(item, path);
        if (!it) return;
        const from = c.oneOf(it.from, `${path}.from`, nodes);
        const to = c.oneOf(it.to, `${path}.to`, nodes);
        const weight = c.num(it.weight ?? 1, `${path}.weight`, { min: 0, max: LIMITS.edgeWeight, int: true });
        if (!from || !to || weight === undefined) return;
        if (from === to) return void c.fail(path, 'an edge must join two different nodes');
        const key = directed === false && to < from ? `${to}>${from}` : `${from}>${to}`;
        if (seen.has(key)) return void c.fail(path, `${from}-${to} is listed twice`);
        seen.add(key);
        edges.push({ from, to, weight });
      });
      const start = c.oneOf(p.start, 'params.start', nodes);
      const target = c.oneOf(p.target, 'params.target', nodes);
      if (algorithm && directed !== undefined && nodeList && edgeList && start && target && nodes.length === nodeList.length && edges.length === edgeList.length) {
        value = { ...common, type, params: { algorithm, directed, nodes, edges, start, target } };
      }
      break;
    }
    case 'hash-table': {
      const p = params();
      const size = c.num(p.size, 'params.size', { min: 3, max: LIMITS.hashSize, int: true });
      const scheme = c.oneOf(p.scheme, 'params.scheme', HASH_SCHEMES);
      const list = c.array(p.operations, 'params.operations', LIMITS.hashOperations);
      const operations: HashOperation[] = [];
      (list ?? []).forEach((item, i) => {
        const path = `params.operations[${i}]`;
        const it = c.obj(item, path);
        if (!it) return;
        const op = c.oneOf(it.op, `${path}.op`, ['insert', 'search', 'delete'] as const);
        const key = c.num(it.key, `${path}.key`, { min: 0, max: LIMITS.hashKey, int: true });
        if (op && key !== undefined) operations.push({ op, key });
      });
      if (size !== undefined && scheme && list && operations.length === list.length) value = { ...common, type, params: { size, scheme, operations } };
      break;
    }
    case 'recursion': {
      const p = params();
      const fn = c.oneOf(p.fn, 'params.fn', RECURSIVE_FUNCTIONS);
      const lim = fn ? RECURSION_LIMITS[fn] : { min: 0, max: 0 };
      const n = c.num(p.n, 'params.n', { min: lim.min, max: lim.max, int: true });
      const memo = c.bool(p.memo ?? false, 'params.memo');
      if (fn && n !== undefined && memo !== undefined) value = { ...common, type, params: { fn, n, memo } };
      break;
    }
    case 'dp': {
      const p = params();
      const problem = c.oneOf(p.problem, 'params.problem', DP_PROBLEMS);
      const text = (v: unknown, path: string) => {
        const s = c.str(v ?? '', path, LIMITS.dpString, { allowEmpty: true });
        if (s !== undefined && !/^[A-Za-z0-9]*$/.test(s)) return c.fail(path, 'must be letters and digits');
        return s;
      };
      const a = text(p.a, 'params.a');
      const b = text(p.b, 'params.b');
      const weights = c.ints(p.weights ?? [], 'params.weights', LIMITS.dpItems, 1, LIMITS.dpWeight);
      const values = c.ints(p.values ?? [], 'params.values', LIMITS.dpItems, 1, LIMITS.dpValue);
      const capacity = c.num(p.capacity ?? 1, 'params.capacity', { min: 1, max: LIMITS.dpCapacity, int: true });
      if (weights && values && weights.length !== values.length) c.fail('params.values', 'needs one value per weight');
      if (problem && a !== undefined && b !== undefined && weights && values && capacity !== undefined && !c.errors.length) {
        value = { ...common, type, params: { problem, a, b, weights, values, capacity } };
      }
      break;
    }
  }

  if (c.errors.length || !value) {
    return { ok: false, errors: c.errors.length ? c.errors : ['visualisation is incomplete'] };
  }
  return { ok: true, value };
}

/** Parses JSON text and validates it; never throws. */
export function parseVisualization(json: string): ValidationResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: ['not valid JSON'] };
  }
  return validateVisualization(raw);
}

// ---- Helpers for renderers --------------------------------------------------------------

/** Current slider values by name. */
export function variableScope(v: Pick<Visualization, 'variables'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of v.variables) out[x.name] = x.value;
  return out;
}

export function variableValue(v: Pick<Visualization, 'variables'>, name: string, fallback = 0): number {
  return v.variables.find((x) => x.name === name)?.value ?? fallback;
}

/** Returns a copy with one variable set (clamped to its range). */
export function withVariable<T extends Visualization>(v: T, name: string, value: number): T {
  return {
    ...v,
    variables: v.variables.map((x) => (x.name === name ? { ...x, value: Math.min(x.max, Math.max(x.min, value)) } : x)),
  };
}

