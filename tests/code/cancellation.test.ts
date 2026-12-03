/**
 * @jest-environment node
 *
 * End to end on real threads: the page supervisor and the worker prelude,
 * from their source strings, with each run in a Node worker thread standing
 * in for the WebView's Web Worker. Proves that the time limit, Stop and the
 * output budget end code that never yields (`while (true)`), by terminating
 * its thread. (Isolation from the app is covered in prelude.test.ts; a Node
 * worker is not a sandbox and is used here only for its terminate().)
 */
import * as vm from 'node:vm';
import { Worker } from 'node:worker_threads';

import { SUPERVISOR_SOURCE, WORKER_PRELUDE } from '@/features/code/sandbox/page';
import { DEFAULT_LIMITS, type RunLimits } from '@/features/code/sandbox/protocol';

type End = { type: 'end'; status: string; truncated: boolean; durationMs: number };

const BOOTSTRAP = `
const { parentPort, workerData } = require('worker_threads');
const vm = require('vm');
globalThis.self = globalThis;
self.postMessage = (m) => parentPort.postMessage(m);
self.importScripts = (url) => vm.runInThisContext(workerData.scripts[url], { filename: url });
self.addEventListener = () => {};
vm.runInThisContext(workerData.prelude, { filename: 'blob:prelude' });
`;

function harness() {
  const createSupervisor = vm.runInContext(
    `${SUPERVISOR_SOURCE}\ncreateSupervisor`,
    vm.createContext({}),
  ) as (env: unknown) => { receive: (raw: string) => void };
  const posted: Record<string, unknown>[] = [];
  const exits: Promise<number>[] = [];
  let resolveEnd: (e: End) => void = () => undefined;
  const ended = new Promise<End>((r) => (resolveEnd = r));
  const sup = createSupervisor({
    post: (o: Record<string, unknown>) => {
      posted.push(o);
      if (o.type === 'end') resolveEnd(o as End);
    },
    now: () => Date.now(),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    createWorker: (
      code: string,
      limits: RunLimits,
      on: { message: (d: unknown) => void; error: (m: string) => void },
    ) => {
      const userUrl = 'blob:user';
      const w = new Worker(BOOTSTRAP, {
        eval: true,
        workerData: {
          scripts: { [userUrl]: `__emeraldMain(async function () {\n${code}\n});` },
          prelude: `${WORKER_PRELUDE}\nemeraldPrelude(${JSON.stringify({ limits, userUrl })});`,
        },
      });
      w.on('message', (d) => on.message(d));
      w.on('error', (e) => on.error(String(e)));
      exits.push(new Promise((r) => w.on('exit', r)));
      return { terminate: () => void w.terminate() };
    },
  });
  const run = (code: string, limits: Partial<RunLimits> = {}) =>
    sup.receive(
      JSON.stringify({
        type: 'run',
        runId: 'r1',
        language: 'javascript',
        code,
        limits: { ...DEFAULT_LIMITS, ...limits },
      }),
    );
  const output = () =>
    posted
      .filter((p) => p.type === 'output')
      .flatMap((p) => p.chunks as { text: string }[])
      .map((c) => c.text);
  return { sup, run, ended, exits, output };
}

describe('cancellation on real threads', () => {
  jest.setTimeout(15_000);

  it('a normal program finishes with its output', async () => {
    const h = harness();
    h.run("console.log('a'); await new Promise((r) => setTimeout(r, 20)); console.log('b');");
    expect((await h.ended).status).toBe('ok');
    expect(h.output()).toEqual(['a', 'b']);
    await Promise.all(h.exits);
  });

  it('the time limit ends an infinite loop by terminating its thread', async () => {
    const h = harness();
    const t0 = Date.now();
    h.run('while (true) {}', { timeMs: 300 });
    const end = await h.ended;
    expect(end.status).toBe('timeout');
    expect(Date.now() - t0).toBeLessThan(3_000);
    await expect(Promise.all(h.exits)).resolves.toBeDefined();
  });

  it('Stop ends an infinite loop', async () => {
    const h = harness();
    h.run('for (;;) {}', { timeMs: 60_000 });
    setTimeout(() => h.sup.receive(JSON.stringify({ type: 'stop', runId: 'r1' })), 100);
    expect((await h.ended).status).toBe('cancelled');
    await Promise.all(h.exits);
  });

  it('an endless stream of output is cut at the budget and the thread is ended', async () => {
    const h = harness();
    h.run("let i = 0; while (true) console.log('line ' + i++);", {
      timeMs: 60_000,
      outputLines: 10,
    });
    const end = await h.ended;
    expect(end).toMatchObject({ status: 'output-limit', truncated: true });
    expect(h.output()).toHaveLength(10);
    await Promise.all(h.exits);
  });
});
