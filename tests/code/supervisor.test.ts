/**
 * @jest-environment node
 *
 * The page supervisor, evaluated from its source string in a separate V8
 * context, driven with a fake worker and a manual clock. The worker never
 * answers in the "infinite loop" cases: only terminate() can end it.
 */
import * as vm from 'node:vm';

import { SUPERVISOR_SOURCE } from '@/features/code/sandbox/page';
import { DEFAULT_LIMITS, LIMIT_BOUNDS } from '@/features/code/sandbox/protocol';

type Posted = Record<string, unknown> & { type: string };
type WorkerHooks = {
  message: (d: unknown) => void;
  error: (message: string, line?: number) => void;
};

function setup(options: { failCreate?: boolean } = {}) {
  const createSupervisor = vm.runInContext(
    `${SUPERVISOR_SOURCE}\ncreateSupervisor`,
    vm.createContext({}),
  ) as (env: unknown) => {
    receive: (raw: unknown) => void;
    busy: () => boolean;
  };
  let now = 0;
  let seq = 0;
  let timers: { id: number; at: number; fn: () => void }[] = [];
  const posted: Posted[] = [];
  const workers: {
    code: string;
    limits: typeof DEFAULT_LIMITS;
    on: WorkerHooks;
    terminate: jest.Mock;
  }[] = [];
  const env = {
    post: (o: Posted) => posted.push(JSON.parse(JSON.stringify(o))),
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.push({ id, at: now + ms, fn });
      return id;
    },
    clearTimeout: (id: number) => {
      timers = timers.filter((t) => t.id !== id);
    },
    createWorker: (code: string, limits: typeof DEFAULT_LIMITS, on: WorkerHooks) => {
      if (options.failCreate) throw new Error('no worker');
      const w = { code, limits, on, terminate: jest.fn() };
      workers.push(w);
      return { terminate: w.terminate };
    },
  };
  const sup = createSupervisor(env);
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter((t) => t !== due);
      now = due.at;
      due.fn();
    }
    now = until;
  };
  const run = (code = 'x', limits: Partial<typeof DEFAULT_LIMITS> = DEFAULT_LIMITS, runId = 'r1') =>
    sup.receive(JSON.stringify({ type: 'run', runId, language: 'javascript', code, limits }));
  const ends = () => posted.filter((p) => p.type === 'end');
  const outputText = () =>
    posted
      .filter((p) => p.type === 'output')
      .flatMap((p) => p.chunks as { text: string }[])
      .map((c) => c.text)
      .join('');
  return { sup, posted, workers, advance, run, ends, outputText };
}

describe('sandbox supervisor', () => {
  it('runs, batches output and finishes when the worker reports done', () => {
    const s = setup();
    s.run('console.log(1)');
    expect(s.posted[0]).toEqual({ type: 'started', runId: 'r1' });
    expect(s.workers[0]!.code).toBe('console.log(1)');
    s.workers[0]!.on.message({ k: 'out', s: 'out', t: 'a' });
    s.workers[0]!.on.message({ k: 'out', s: 'err', t: 'b' });
    expect(s.posted.filter((p) => p.type === 'output')).toHaveLength(0);
    s.advance(60);
    expect(s.posted.filter((p) => p.type === 'output')).toEqual([
      {
        type: 'output',
        runId: 'r1',
        chunks: [
          { stream: 'out', text: 'a' },
          { stream: 'err', text: 'b' },
        ],
      },
    ]);
    s.advance(20);
    s.workers[0]!.on.message({ k: 'done' });
    expect(s.ends()).toEqual([
      { type: 'end', runId: 'r1', status: 'ok', durationMs: 80, truncated: false },
    ]);
    expect(s.workers[0]!.terminate).toHaveBeenCalledTimes(1);
    expect(s.sup.busy()).toBe(false);
  });

  it('terminates a worker that never answers at the time limit', () => {
    const s = setup();
    s.run('while (true) {}', { ...DEFAULT_LIMITS, timeMs: 1_000 });
    s.advance(999);
    expect(s.ends()).toEqual([]);
    expect(s.workers[0]!.terminate).not.toHaveBeenCalled();
    s.advance(1);
    expect(s.ends()).toEqual([
      { type: 'end', runId: 'r1', status: 'timeout', durationMs: 1_000, truncated: false },
    ]);
    expect(s.workers[0]!.terminate).toHaveBeenCalledTimes(1);
    // Anything the dead worker still says is ignored.
    s.workers[0]!.on.message({ k: 'out', s: 'out', t: 'late' });
    s.workers[0]!.on.message({ k: 'done' });
    s.advance(1_000);
    expect(s.ends()).toHaveLength(1);
    expect(s.outputText()).toBe('');
  });

  it('cancels on Stop for the current run only', () => {
    const s = setup();
    s.run();
    s.sup.receive(JSON.stringify({ type: 'stop', runId: 'other' }));
    expect(s.ends()).toEqual([]);
    s.advance(300);
    s.sup.receive(JSON.stringify({ type: 'stop', runId: 'r1' }));
    expect(s.ends()).toEqual([
      { type: 'end', runId: 'r1', status: 'cancelled', durationMs: 300, truncated: false },
    ]);
    expect(s.workers[0]!.terminate).toHaveBeenCalledTimes(1);
  });

  it('cuts output at the character budget and stops the run', () => {
    const s = setup();
    s.run('flood', { ...DEFAULT_LIMITS, outputChars: 1_000 });
    s.workers[0]!.on.message({ k: 'out', s: 'out', t: 'x'.repeat(600) });
    s.workers[0]!.on.message({ k: 'out', s: 'out', t: 'y'.repeat(600) });
    s.workers[0]!.on.message({ k: 'out', s: 'out', t: 'z' });
    expect(s.outputText()).toBe('x'.repeat(600) + 'y'.repeat(400));
    expect(s.ends()).toEqual([
      expect.objectContaining({ status: 'output-limit', truncated: true }),
    ]);
    expect(s.workers[0]!.terminate).toHaveBeenCalled();
  });

  it('cuts output at the line budget', () => {
    const s = setup();
    s.run('flood', { ...DEFAULT_LIMITS, outputLines: 10 });
    s.workers[0]!.on.message({
      k: 'out',
      s: 'out',
      t: Array.from({ length: 30 }, (_, i) => `l${i}`).join('\n'),
    });
    expect(s.outputText().split('\n')).toHaveLength(10);
    expect(s.ends()[0]).toMatchObject({ status: 'output-limit', truncated: true });
  });

  it('stops when the worker reports its own output budget is spent', () => {
    const s = setup();
    s.run();
    s.workers[0]!.on.message({ k: 'limit' });
    expect(s.ends()[0]).toMatchObject({ status: 'output-limit', truncated: true });
  });

  it('reports errors with the line in the user code', () => {
    const s = setup();
    s.run();
    s.workers[0]!.on.message({ k: 'error', m: 'TypeError: x is not a function', l: 4 });
    expect(s.ends()[0]).toMatchObject({
      status: 'error',
      error: { message: 'TypeError: x is not a function', line: 4 },
    });
    const t = setup();
    t.run();
    t.workers[0]!.on.error('SyntaxError: Unexpected token', 2);
    expect(t.ends()[0]).toMatchObject({
      status: 'error',
      error: { message: 'SyntaxError: Unexpected token', line: 2 },
    });
  });

  it('refuses languages it cannot run and fails closed without a worker', () => {
    const s = setup();
    s.sup.receive(
      JSON.stringify({
        type: 'run',
        runId: 'p1',
        language: 'python',
        code: 'print(1)',
        limits: DEFAULT_LIMITS,
      }),
    );
    expect(s.workers).toHaveLength(0);
    expect(s.ends()[0]).toMatchObject({ runId: 'p1', status: 'unavailable' });

    const t = setup({ failCreate: true });
    t.run();
    expect(t.ends()[0]).toMatchObject({ status: 'unavailable' });
  });

  it('clamps limits and rejects oversized programs', () => {
    const s = setup();
    s.run('x', { timeMs: 1, outputChars: 1e12, outputLines: -5 });
    expect(s.workers[0]!.limits).toEqual({
      timeMs: LIMIT_BOUNDS.timeMs[0],
      outputChars: LIMIT_BOUNDS.outputChars[1],
      outputLines: LIMIT_BOUNDS.outputLines[0],
    });
    s.advance(LIMIT_BOUNDS.timeMs[0]);
    expect(s.ends()[0]).toMatchObject({ status: 'timeout' });

    const t = setup();
    t.run('x'.repeat(100_001));
    expect(t.workers).toHaveLength(0);
    expect(t.ends()[0]).toMatchObject({ status: 'error' });
  });

  it('a new run replaces a running one, and junk is ignored', () => {
    const s = setup();
    s.run('a', DEFAULT_LIMITS, 'r1');
    s.run('b', DEFAULT_LIMITS, 'r2');
    expect(s.workers[0]!.terminate).toHaveBeenCalled();
    expect(s.ends()).toEqual([expect.objectContaining({ runId: 'r1', status: 'cancelled' })]);
    for (const junk of ['{', 'null', '[]', JSON.stringify({ type: 'eval', code: '1' }), 7])
      s.sup.receive(junk);
    expect(s.sup.busy()).toBe(true);
    s.workers[1]!.on.message('not an object');
    s.workers[1]!.on.message({ k: 'unknown' });
    expect(s.ends()).toHaveLength(1);
  });
});
