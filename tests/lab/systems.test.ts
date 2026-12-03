import { CATALOGUE } from '@/features/lab/catalogue';
import { bits, parseAddresses, simulateCache, splitAddress } from '@/features/lab/engines/cache';
import { chooseHole, heapStats, simulateHeap } from '@/features/lab/engines/heap';
import { simulateLru } from '@/features/lab/engines/lru';
import { countFaults, simulatePaging } from '@/features/lab/engines/paging';
import { formatProgram, MAX_INSTRUCTIONS, parseProgram, simulatePipeline } from '@/features/lab/engines/pipeline';
import { seededInts } from '@/features/lab/engines/random';
import { LIMITS, validateVisualization, type HeapOperation, type PipelineInstruction } from '@/features/lab/schema';

const prog = (text: string): PipelineInstruction[] => {
  const r = parseProgram(text);
  if (!r.ok) throw new Error(r.error);
  return r.instructions;
};
const cycles = (text: string, forwarding: boolean) => simulatePipeline(prog(text), forwarding).cycles;

describe('pipeline timing', () => {
  it('runs n independent instructions in n + 4 cycles', () => {
    for (const n of [1, 3, 5, 12]) {
      const text = Array.from({ length: n }, (_, i) => `add r${i + 1}, r20, r21`).join('\n');
      for (const fwd of [false, true]) {
        const t = simulatePipeline(prog(text), fwd);
        expect(t.cycles).toBe(n + 4);
        expect(t.stalls).toBe(0);
        expect(t.cpi).toBe(1);
      }
    }
  });

  it('stalls RAW hazards by distance without forwarding', () => {
    expect(cycles('add r1, r2, r3\nsub r4, r1, r5', false)).toBe(6 + 2);
    expect(cycles('add r1, r2, r3\nor r6, r7, r8\nsub r4, r1, r5', false)).toBe(7 + 1);
    expect(cycles('add r1, r2, r3\nor r6, r7, r8\nand r9, r7, r8\nsub r4, r1, r5', false)).toBe(8);
    const t = simulatePipeline(prog('add r1, r2, r3\nsub r4, r1, r5'), false);
    expect(t.rows[1]!.stalls).toBe(2);
    expect(t.rows[1]!.reason).toMatch(/r1/);
    // The consumer leaves ID in the producer's WB cycle (write first half, read second half).
    const wb = t.rows[0]!.cells.find((c) => c.stage === 'WB')!.cycle;
    const lastId = t.rows[1]!.cells.filter((c) => c.stage === 'ID').at(-1)!.cycle;
    expect(lastId).toBe(wb);
  });

  it('forwards ALU results without stalls and stalls a load-use once', () => {
    expect(cycles('add r1, r2, r3\nsub r4, r1, r5', true)).toBe(6);
    expect(cycles('lw r1, 0(r2)\nadd r3, r1, r4', true)).toBe(7);
    expect(cycles('lw r1, 0(r2)\nadd r3, r1, r4', false)).toBe(8);
    expect(cycles('lw r1, 0(r2)\nnop\nadd r3, r1, r4', true)).toBe(7);
    // Store data is needed in EX too.
    expect(cycles('lw r1, 0(r2)\nsw r1, 0(r3)', true)).toBe(7);
  });

  it('costs two cycles for a taken branch and none for a not-taken one', () => {
    expect(cycles('beq r1, r2, taken\nadd r3, r4, r5', true)).toBe(6 + 2);
    expect(cycles('beq r1, r2, not\nadd r3, r4, r5', true)).toBe(6);
    const t = simulatePipeline(prog('beq r1, r2, taken\nadd r3, r4, r5'), true);
    expect(t.flushed).toBe(2);
    expect(t.branchPenalty).toBe(2);
    expect(t.rows.filter((r) => r.index == null)).toHaveLength(2);
    expect(t.rows.filter((r) => r.index == null).every((r) => r.cells.every((c) => c.kind === 'flushed'))).toBe(true);
  });

  it('never treats register 0 as a dependency', () => {
    expect(cycles('add r0, r1, r2\nsub r3, r0, r0', false)).toBe(6);
    expect(cycles('lw r0, 0(r1)\nadd r3, r0, r4', true)).toBe(6);
  });

  it('times the catalogue program as counted by hand', () => {
    const viz = CATALOGUE.find((e) => e.id === 'pipeline')!.create();
    if (viz.type !== 'pipeline') throw new Error('expected pipeline');
    const slow = simulatePipeline(viz.params.instructions, false);
    // 7 instructions: 11 ideal + stalls 2 (lw→add) + 2 (add→sub) + 1 (sub→beq) + 2 (or→sw) + 2 (taken branch).
    expect(slow).toMatchObject({ cycles: 20, ideal: 11, stalls: 7, branchPenalty: 2, flushed: 2 });
    const fast = simulatePipeline(viz.params.instructions, true);
    // Only the load-use stall and the branch remain.
    expect(fast).toMatchObject({ cycles: 14, stalls: 1, branchPenalty: 2 });
  });

  it('parses and formats programs, with line numbers on errors', () => {
    const text = 'lw r1, 0(r2)\n  add r3,r1,r4  # comment\n\nsw r9, 4(r2)\nbeq r5, r0, taken\nnop';
    const p = prog(text);
    expect(p).toEqual([
      { op: 'lw', rd: 1, rs: 2, rt: 0, taken: false },
      { op: 'add', rd: 3, rs: 1, rt: 4, taken: false },
      { op: 'sw', rd: 0, rs: 2, rt: 9, taken: false },
      { op: 'beq', rd: 0, rs: 5, rt: 0, taken: true },
      { op: 'nop', rd: 0, rs: 0, rt: 0, taken: false },
    ]);
    expect(prog(formatProgram(p))).toEqual(p);
    const bad = parseProgram('add r1, r2, r3\nmul r1, r2, r3');
    expect(bad).toMatchObject({ ok: false, line: 2 });
    expect(parseProgram('add r1, r2, r32').ok).toBe(false);
    expect(parseProgram('beq r1, r2').ok).toBe(false);
    expect(parseProgram('').ok).toBe(false);
    expect(parseProgram(new Array(13).fill('nop').join('\n')).ok).toBe(false);
    expect(MAX_INSTRUCTIONS).toBe(LIMITS.instructions);
  });
});

describe('cache simulation', () => {
  const dm = { lines: 4, blockSize: 16, ways: 1, policy: 'lru' as const };

  it('splits addresses into tag, index and offset', () => {
    expect(splitAddress(0x1234, dm)).toEqual({ block: 0x123, tag: 0x123 >> 2, index: 0x123 & 3, offset: 4 });
    expect(splitAddress(200, { lines: 8, blockSize: 8, ways: 2 })).toEqual({ block: 25, tag: 6, index: 1, offset: 0 });
    const t = simulateCache(dm, [0]);
    expect(t).toMatchObject({ sets: 4, offsetBits: 4, indexBits: 2 });
    expect(bits(5, 4)).toBe('0101');
    expect(bits(1, 0)).toBe('');
  });

  it('thrashes a direct-mapped cache with two conflicting blocks; two ways fix it', () => {
    const pingPong = [0, 64, 0, 64, 0, 64, 0, 64];
    const d = simulateCache(dm, pingPong);
    expect(d.hits).toBe(0);
    expect(d).toMatchObject({ compulsory: 2, conflict: 6, capacity: 0 });
    const two = simulateCache({ ...dm, ways: 2 }, pingPong);
    expect(two.hits).toBe(6);
    expect(two.misses).toBe(2);
  });

  it('gets spatial locality from the block size', () => {
    const t = simulateCache(dm, [0, 4, 8, 12, 16]);
    expect(t.events.map((e) => e.hit)).toEqual([false, true, true, true, false]);
  });

  it('matches the key-level LRU simulation when fully associative', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const addresses = seededInts(40, 0, 511, seed);
      const lines = [1, 2, 4, 8, 16][seed % 5]!;
      const t = simulateCache({ lines, blockSize: 16, ways: lines, policy: 'lru' }, addresses);
      const keys = addresses.map((a) => String(Math.floor(a / 16)));
      const lru = simulateLru(Math.min(lines, 8), keys.slice(0, 40));
      if (lines <= 8) {
        expect(t.hits).toBe(lru.hits);
        expect(t.evictions).toBe(lru.evictions);
      }
      // Fully associative: no conflict misses; compulsory = distinct blocks.
      expect(t.conflict).toBe(0);
      expect(t.compulsory).toBe(new Set(keys).size);
      expect(t.compulsory + t.capacity + t.conflict).toBe(t.misses);
    }
  });

  it('tells LRU and FIFO apart', () => {
    // Blocks A B A C A with room for two: LRU keeps A (it was just used), FIFO evicts it.
    const trace = [0, 16, 0, 32, 0];
    const lru = simulateCache({ lines: 2, blockSize: 16, ways: 2, policy: 'lru' }, trace);
    const fifo = simulateCache({ lines: 2, blockSize: 16, ways: 2, policy: 'fifo' }, trace);
    expect(lru.hits).toBe(2);
    expect(fifo.hits).toBe(1);
    expect(fifo.events[3]!.evicted).toBe(0);
    expect(lru.events[3]!.evicted).toBe(1);
  });

  it('classifies capacity misses', () => {
    // Cycling through 5 blocks in a 4-line fully associative LRU cache misses every time after the first pass.
    const t = simulateCache({ lines: 4, blockSize: 16, ways: 4, policy: 'lru' }, [0, 16, 32, 48, 64, 0, 16, 32, 48, 64]);
    expect(t).toMatchObject({ hits: 0, compulsory: 5, capacity: 5, conflict: 0 });
  });

  it('runs the catalogue default and keeps snapshots per step', () => {
    const viz = CATALOGUE.find((e) => e.id === 'cache')!.create();
    if (viz.type !== 'cache') throw new Error('expected cache');
    const t = simulateCache(viz.params, viz.params.addresses);
    // 0 m, 4 h, 64 m, 0 m, 32 m, 36 h, 128 m, 64 m, 16 m, 20 h, 0 m, 48 m.
    expect(t.events.map((e) => (e.hit ? 'h' : 'm')).join('')).toBe('mhmmmhmmmhmm');
    // The last access to block 0 would also miss in a 4-line fully associative LRU cache (blocks 2, 8, 4 and 1 came since): capacity.
    expect(t).toMatchObject({ hits: 3, compulsory: 6, conflict: 2, capacity: 1 });
    expect(t.events[0]!.sets[0]![0]).toEqual({ valid: true, tag: 0, block: 0 });
    expect(t.events[2]!.sets[0]![0]!.block).toBe(4);
    expect(t.events[0]!.sets[0]![0]!.block).toBe(0);
  });

  it('parses decimal and hex address lists', () => {
    expect(parseAddresses('0 4, 0x40\n128')).toEqual({ ok: true, addresses: [0, 4, 64, 128] });
    expect(parseAddresses('12 abc').ok).toBe(false);
    expect(parseAddresses('70000').ok).toBe(false);
    expect(parseAddresses('').ok).toBe(true);
  });
});

describe('paging', () => {
  const belady = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];

  it('reproduces the textbook fault counts and Belady’s anomaly', () => {
    expect(countFaults('fifo', 3, belady)).toBe(9);
    expect(countFaults('fifo', 4, belady)).toBe(10);
    expect(countFaults('lru', 3, belady)).toBe(10);
    expect(countFaults('lru', 4, belady)).toBe(8);
    expect(countFaults('opt', 3, belady)).toBe(7);
    expect(countFaults('opt', 4, belady)).toBe(6);
  });

  it('translates virtual addresses to physical ones', () => {
    const viz = CATALOGUE.find((e) => e.id === 'paging')!.create();
    if (viz.type !== 'paging') throw new Error('expected paging');
    const t = simulatePaging(viz.params, viz.params.addresses);
    expect(t.events.map((e) => e.vpn)).toEqual(belady);
    expect(t.faults).toBe(9);
    for (const e of t.events) {
      expect(e.physical).toBe(e.frame * viz.params.pageSize + e.offset);
      expect(e.offset).toBe(e.address % viz.params.pageSize);
      expect(e.frames[e.frame]).toBe(e.vpn);
      expect(e.pageTable.find((p) => p.vpn === e.vpn)?.frame).toBe(e.frame);
    }
    // First access 1124 = page 1, offset 100, loaded into frame 0.
    expect(t.events[0]).toMatchObject({ vpn: 1, offset: 100, frame: 0, physical: 100, fault: true });
  });

  it('never faults more with more frames under LRU or OPT, and OPT is never beaten', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const pages = seededInts(30, 0, 7, seed);
      for (const policy of ['lru', 'opt'] as const) {
        for (let f = 1; f < 8; f++) expect(countFaults(policy, f + 1, pages)).toBeLessThanOrEqual(countFaults(policy, f, pages));
      }
      for (let f = 1; f <= 8; f++) {
        const opt = countFaults('opt', f, pages);
        expect(opt).toBeLessThanOrEqual(countFaults('lru', f, pages));
        expect(opt).toBeLessThanOrEqual(countFaults('fifo', f, pages));
        // Enough frames for every page: only compulsory faults.
        if (f === 8) expect(countFaults('fifo', f, pages)).toBe(new Set(pages).size);
      }
    }
  });
});

describe('heap allocation', () => {
  const viz = CATALOGUE.find((e) => e.id === 'heap')!.create();
  if (viz.type !== 'heap') throw new Error('expected heap');
  const { size, operations } = viz.params;

  it('fails the last request under first fit but not best fit', () => {
    const first = simulateHeap(size, 'first', operations);
    expect(first.failed).toBe(1);
    expect(first.steps.at(-1)!.kind).toBe('failed');
    expect(first.steps.at(-1)!.note).toMatch(/fragmentation/);
    expect(first.steps.find((s) => s.opIndex === 6)!.at).toBe(0);
    const best = simulateHeap(size, 'best', operations);
    expect(best.failed).toBe(0);
    expect(best.steps.find((s) => s.opIndex === 6)!.at).toBe(30);
    expect(best.steps.at(-1)!.at).toBe(0);
    expect(simulateHeap(size, 'worst', operations).failed).toBe(1);
    expect(simulateHeap(size, 'next', operations).failed).toBe(1);
  });

  it('merges a freed block with free neighbours on both sides', () => {
    const ops: HeapOperation[] = [
      { op: 'alloc', name: 'A', size: 10 },
      { op: 'alloc', name: 'B', size: 10 },
      { op: 'alloc', name: 'C', size: 10 },
      { op: 'free', name: 'A' },
      { op: 'free', name: 'C' },
      { op: 'free', name: 'B' },
    ];
    const t = simulateHeap(40, 'first', ops);
    expect(t.steps[5]!.blocks.filter((b) => b.name == null)).toHaveLength(2);
    expect(t.steps.at(-1)!.blocks).toEqual([{ start: 0, size: 40, name: null }]);
    expect(t.final).toEqual({ free: 40, largest: 40, holes: 1, fragmentation: 0 });
  });

  it('picks holes by policy, with next fit wrapping around', () => {
    const blocks = [
      { start: 0, size: 10, name: null },
      { start: 10, size: 5, name: 'X' },
      { start: 15, size: 30, name: null },
      { start: 45, size: 5, name: 'Y' },
      { start: 50, size: 6, name: null },
    ];
    expect(chooseHole(blocks, 6, 'first')).toBe(0);
    expect(chooseHole(blocks, 6, 'best')).toBe(4);
    expect(chooseHole(blocks, 6, 'worst')).toBe(2);
    expect(chooseHole(blocks, 6, 'next', 20)).toBe(2);
    expect(chooseHole(blocks, 6, 'next', 52)).toBe(4);
    expect(chooseHole(blocks, 6, 'next', 56)).toBe(0);
    expect(chooseHole(blocks, 31, 'first')).toBe(-1);
    expect(heapStats(blocks)).toEqual({ free: 46, largest: 30, holes: 3, fragmentation: 1 - 30 / 46 });
  });

  it('places next-fit allocations after the previous one', () => {
    const ops: HeapOperation[] = [
      { op: 'alloc', name: 'A', size: 8 },
      { op: 'alloc', name: 'B', size: 8 },
      { op: 'free', name: 'A' },
      { op: 'alloc', name: 'C', size: 4 },
    ];
    expect(simulateHeap(32, 'next', ops).steps.at(-1)!.at).toBe(16);
    expect(simulateHeap(32, 'first', ops).steps.at(-1)!.at).toBe(0);
  });

  it('records mistakes as error steps', () => {
    const ops: HeapOperation[] = [
      { op: 'alloc', name: 'A', size: 8 },
      { op: 'alloc', name: 'A', size: 8 },
      { op: 'free', name: 'Z' },
      { op: 'free', name: 'A' },
      { op: 'free', name: 'A' },
      { op: 'alloc', name: 'A', size: 99 },
    ];
    const t = simulateHeap(32, 'first', ops);
    expect(t.steps.slice(1).map((s) => s.kind)).toEqual(['alloc', 'error', 'error', 'free', 'error', 'failed']);
    expect(t.steps[5]!.note).toMatch(/double free/);
    expect(t.errors).toBe(3);
    expect(t.failed).toBe(1);
  });
});

describe('systems catalogue entries', () => {
  it('validate', () => {
    for (const id of ['pipeline', 'cache', 'paging', 'heap']) {
      const r = validateVisualization(CATALOGUE.find((e) => e.id === id)!.create());
      if (!r.ok) throw new Error(`${id}: ${r.errors.join('; ')}`);
    }
  });
});
