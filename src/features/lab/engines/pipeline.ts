import type { PipelineInstruction, PipelineOp } from '../schema';

/**
 * Classic in-order five-stage pipeline (IF, ID, EX, MEM, WB), one
 * instruction issued per cycle, timed from a dynamic instruction trace.
 *
 * - Registers are written in the first half of WB and read in the second
 *   half of ID, so without forwarding a consumer may leave ID in the same
 *   cycle its producer is in WB.
 * - With forwarding an ALU result can feed the very next EX; a load's value
 *   exists only after MEM, so its consumer's EX must come after that.
 * - Every source (including a store's data register and both branch
 *   operands) is needed at the start of EX.
 * - Branches are predicted not taken and resolved at the end of EX, so a
 *   taken branch flushes the two instructions fetched after it.
 * - Register 0 is hardwired to zero and never creates a dependency.
 */

export const STAGES = ['IF', 'ID', 'EX', 'MEM', 'WB'] as const;
export type Stage = (typeof STAGES)[number];

export const MAX_INSTRUCTIONS = 12;
export const MAX_REGISTER = 31;

export type CellKind = 'normal' | 'stall' | 'flushed';
export type PipelineCell = { cycle: number; stage: Stage; kind: CellKind };

export type PipelineRow = {
  /** Index in the program, or null for a wrong-path fetch that is flushed. */
  index: number | null;
  label: string;
  cells: PipelineCell[];
  /** Cycles spent waiting in ID for operands. */
  stalls: number;
  /** Why it stalled, e.g. "waits for r1 from lw (no forwarding)". */
  reason: string | null;
};

export type PipelineTiming = {
  rows: PipelineRow[];
  /** Cycle in which the last instruction finishes WB (cycles are numbered from 1). */
  cycles: number;
  /** n + 4: the cycles with no hazards at all. */
  ideal: number;
  /** Data-hazard stall cycles (bubbles inserted in ID). */
  stalls: number;
  /** Cycles lost to taken branches. */
  branchPenalty: number;
  /** Instructions thrown away after taken branches. */
  flushed: number;
  /** Steady-state cycles per instruction: (cycles - 4) / n. */
  cpi: number;
};

const ALU: ReadonlySet<PipelineOp> = new Set(['add', 'sub', 'and', 'or']);

/** Registers an instruction reads (register 0 excluded). */
export function sourcesOf(ins: PipelineInstruction): number[] {
  const regs =
    ALU.has(ins.op) || ins.op === 'beq' || ins.op === 'sw' ? [ins.rs, ins.rt] : ins.op === 'lw' ? [ins.rs] : [];
  return [...new Set(regs.filter((r) => r !== 0))];
}

/** Register an instruction writes, or null (register 0 is never written). */
export function destinationOf(ins: PipelineInstruction): number | null {
  if (ALU.has(ins.op) || ins.op === 'lw') return ins.rd === 0 ? null : ins.rd;
  return null;
}

export function formatInstruction(ins: PipelineInstruction): string {
  switch (ins.op) {
    case 'nop':
      return 'nop';
    case 'lw':
      return `lw r${ins.rd}, 0(r${ins.rs})`;
    case 'sw':
      return `sw r${ins.rt}, 0(r${ins.rs})`;
    case 'beq':
      return `beq r${ins.rs}, r${ins.rt}, ${ins.taken ? 'taken' : 'not'}`;
    default:
      return `${ins.op} r${ins.rd}, r${ins.rs}, r${ins.rt}`;
  }
}

export function formatProgram(program: readonly PipelineInstruction[]): string {
  return program.map(formatInstruction).join('\n');
}

export type ParseResult = { ok: true; instructions: PipelineInstruction[] } | { ok: false; error: string; line: number };

/**
 * Reads one instruction per line: `add r3, r1, r4`, `lw r1, 0(r2)`,
 * `sw r9, 0(r2)`, `beq r5, r0, taken` (or `not`), `nop`. Commas are
 * optional, `#` starts a comment and blank lines are skipped. Load and
 * store offsets are accepted but not modelled (they do not affect timing).
 */
export function parseProgram(text: string): ParseResult {
  const out: PipelineInstruction[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/#.*$/, '').trim().toLowerCase();
    if (!line) continue;
    const fail = (error: string): ParseResult => ({ ok: false, error: `Line ${i + 1}: ${error}`, line: i + 1 });
    if (out.length >= MAX_INSTRUCTIONS) return fail(`at most ${MAX_INSTRUCTIONS} instructions`);
    const [opText, ...rest] = line.split(/\s+/);
    const args = rest.join(' ').split(/[\s,]+/).filter((s) => s.length > 0);
    const op = opText as PipelineOp;
    const reg = (s: string | undefined): number | null => {
      const m = s ? /^\$?r?(\d{1,2})$/.exec(s) : null;
      if (!m) return null;
      const n = Number(m[1]);
      return n <= MAX_REGISTER ? n : null;
    };
    /** "0(r2)" or "(r2)" or "r2": the base register. */
    const base = (s: string | undefined): number | null => {
      if (!s) return null;
      const m = /^-?\d*\((.+)\)$/.exec(s);
      return reg(m ? m[1] : s);
    };
    switch (op) {
      case 'nop':
        if (args.length) return fail('nop takes no operands');
        out.push({ op, rd: 0, rs: 0, rt: 0, taken: false });
        break;
      case 'add':
      case 'sub':
      case 'and':
      case 'or': {
        const [rd, rs, rt] = [reg(args[0]), reg(args[1]), reg(args[2])];
        if (args.length !== 3 || rd == null || rs == null || rt == null) return fail(`write ${op} rd, rs, rt with registers r0 to r${MAX_REGISTER}`);
        out.push({ op, rd, rs, rt, taken: false });
        break;
      }
      case 'lw': {
        const rd = reg(args[0]);
        const rs = base(args[1]);
        if (args.length !== 2 || rd == null || rs == null) return fail('write lw rd, 0(rs)');
        out.push({ op, rd, rs, rt: 0, taken: false });
        break;
      }
      case 'sw': {
        const rt = reg(args[0]);
        const rs = base(args[1]);
        if (args.length !== 2 || rt == null || rs == null) return fail('write sw rt, 0(rs)');
        out.push({ op, rd: 0, rs, rt, taken: false });
        break;
      }
      case 'beq': {
        const rs = reg(args[0]);
        const rt = reg(args[1]);
        const outcome = args[2];
        if (args.length !== 3 || rs == null || rt == null || !(outcome === 'taken' || outcome === 'not' || outcome === 't' || outcome === 'n')) {
          return fail('write beq rs, rt, taken (or not)');
        }
        out.push({ op, rd: 0, rs, rt, taken: outcome === 'taken' || outcome === 't' });
        break;
      }
      default:
        return fail(`unknown instruction '${opText}' (use add, sub, and, or, lw, sw, beq, nop)`);
    }
  }
  if (!out.length) return { ok: false, error: 'Write at least one instruction', line: 1 };
  return { ok: true, instructions: out };
}

/** Times a program through the pipeline. */
export function simulatePipeline(program: readonly PipelineInstruction[], forwarding: boolean): PipelineTiming {
  if (program.length > MAX_INSTRUCTIONS) throw new Error(`At most ${MAX_INSTRUCTIONS} instructions`);
  const rows: PipelineRow[] = [];
  // Per instruction: first IF cycle, first and last ID cycle, then EX = d + 1, MEM = d + 2, WB = d + 3.
  const f: number[] = [];
  const s: number[] = [];
  const d: number[] = [];
  const lastWriter = new Map<number, number>();
  let stalls = 0;
  let flushed = 0;

  program.forEach((ins, i) => {
    const prev = i - 1;
    if (i === 0) f[i] = 1;
    else if (program[prev]!.taken) f[i] = d[prev]! + 2; // fetched the cycle after the branch leaves EX
    else f[i] = s[prev]!; // fetched as its predecessor moves into ID
    s[i] = Math.max(f[i]! + 1, i === 0 ? 0 : d[prev]! + 1);

    let need = s[i]!;
    let reason: string | null = null;
    for (const r of sourcesOf(ins)) {
      const p = lastWriter.get(r);
      if (p === undefined) continue;
      const producer = program[p]!;
      const ex = d[p]! + 1;
      const mem = d[p]! + 2;
      const wb = d[p]! + 3;
      // Last ID cycle the consumer must reach before its operand exists for it.
      const ready = !forwarding ? wb : producer.op === 'lw' ? mem : ex;
      if (ready > need) {
        need = ready;
        reason = `waits for r${r} from ${producer.op} (${forwarding ? (producer.op === 'lw' ? 'loaded after MEM' : 'forwarded') : 'no forwarding, read after WB'})`;
      }
    }
    d[i] = need;
    const waits = d[i]! - s[i]!;
    stalls += waits;

    const cells: PipelineCell[] = [];
    for (let c = f[i]!; c < s[i]!; c++) cells.push({ cycle: c, stage: 'IF', kind: c === f[i] ? 'normal' : 'stall' });
    for (let c = s[i]!; c <= d[i]!; c++) cells.push({ cycle: c, stage: 'ID', kind: c === d[i] ? 'normal' : 'stall' });
    cells.push({ cycle: d[i]! + 1, stage: 'EX', kind: 'normal' }, { cycle: d[i]! + 2, stage: 'MEM', kind: 'normal' }, { cycle: d[i]! + 3, stage: 'WB', kind: 'normal' });
    rows.push({ index: i, label: formatInstruction(ins), cells, stalls: waits, reason: waits > 0 ? reason : null });

    const dest = destinationOf(ins);
    if (dest != null) lastWriter.set(dest, i);

    if (ins.taken) {
      // Wrong path: one fetched when the branch entered ID (held in IF while it stalled), one when it reached EX.
      const ex = d[i]! + 1;
      const first: PipelineCell[] = [];
      for (let c = s[i]!; c < ex; c++) first.push({ cycle: c, stage: 'IF', kind: 'flushed' });
      first.push({ cycle: ex, stage: 'ID', kind: 'flushed' });
      rows.push({ index: null, label: 'wrong path (flushed)', cells: first, stalls: 0, reason: null });
      rows.push({ index: null, label: 'wrong path (flushed)', cells: [{ cycle: ex, stage: 'IF', kind: 'flushed' }], stalls: 0, reason: null });
      flushed += 2;
    }
  });

  const n = program.length;
  const cycles = n ? d[n - 1]! + 3 : 0;
  const ideal = n ? n + 4 : 0;
  return {
    rows,
    cycles,
    ideal,
    stalls,
    branchPenalty: cycles - ideal - stalls,
    flushed,
    cpi: n ? (cycles - 4) / n : 0,
  };
}

/** What each row is doing in a given cycle, or null when it is not in the pipeline. */
export function cellAt(row: PipelineRow, cycle: number): PipelineCell | null {
  return row.cells.find((c) => c.cycle === cycle) ?? null;
}
