/**
 * @jest-environment node
 *
 * The worker prelude, evaluated in its own V8 context (node:vm) standing in
 * for a dedicated worker. The fake global puts networking, storage and
 * worker APIs on its prototype, as WorkerGlobalScope does, and keeps a
 * record of anything that reaches them. The app's own globals live in the
 * Jest realm and must not be reachable from the code.
 */
import * as vm from 'node:vm';

import { WORKER_PRELUDE } from '@/features/code/sandbox/page';
import { DEFAULT_LIMITS, type RunLimits } from '@/features/code/sandbox/protocol';

type Msg = { k: string; s?: string; t?: string; m?: string; l?: number };

const USER_URL = 'blob:https://sandbox.emerald.invalid/0b1c-user';

function startWorker(code: string, limits: RunLimits = DEFAULT_LIMITS) {
  const messages: Msg[] = [];
  const reached: string[] = [];
  const scripts: Record<string, string> = {
    [USER_URL]: `__emeraldMain(async function () {\n${code}\n});`,
  };
  const handles: ReturnType<typeof setTimeout>[] = [];
  let ctx: vm.Context;
  const proto = {
    fetch: () => reached.push('fetch'),
    XMLHttpRequest: function XMLHttpRequest() {
      reached.push('xhr');
    },
    WebSocket: function WebSocket() {
      reached.push('ws');
    },
    EventSource: function EventSource() {},
    indexedDB: { open: () => reached.push('idb') },
    caches: {},
    BroadcastChannel: function BroadcastChannel() {},
    Worker: function Worker() {},
    navigator: { storage: { getDirectory: () => reached.push('opfs') } },
    postMessage: (m: Msg) => messages.push(JSON.parse(JSON.stringify(m)) as Msg),
    importScripts: (url: string) => {
      const src = scripts[url];
      if (src === undefined) throw new Error(`not allowed: ${url}`);
      vm.runInContext(src, ctx, { filename: url });
    },
    setTimeout: (fn: () => void, ms: number) => {
      const h = setTimeout(fn, ms);
      handles.push(h);
      return h;
    },
    clearTimeout: (h: ReturnType<typeof setTimeout>) => clearTimeout(h),
    setInterval: (fn: () => void, ms: number) => {
      const h = setInterval(fn, ms);
      handles.push(h);
      return h;
    },
    clearInterval: (h: ReturnType<typeof setInterval>) => clearInterval(h),
    addEventListener: () => undefined,
  };
  const g = Object.create(proto) as Record<string, unknown>;
  g.self = g;
  ctx = vm.createContext(g);
  vm.runInContext(
    `${WORKER_PRELUDE}\nemeraldPrelude(${JSON.stringify({ limits, userUrl: USER_URL })});`,
    ctx,
    { filename: 'blob:prelude' },
  );

  const settled = async (timeoutMs = 2_000) => {
    const end = Date.now() + timeoutMs;
    while (!messages.some((m) => m.k === 'done' || m.k === 'error' || m.k === 'limit')) {
      if (Date.now() > end) throw new Error('worker did not settle');
      await new Promise((r) => setTimeout(r, 5));
    }
    for (const h of handles) {
      clearTimeout(h);
      clearInterval(h);
    }
    return messages;
  };
  const out = () => messages.filter((m) => m.k === 'out').map((m) => m.t);
  return { messages, reached, settled, out };
}

describe('worker prelude', () => {
  it('runs the code, captures console output and reports done', async () => {
    const w = startWorker(
      "console.log('hi', 1 + 1, [1, 'a'], { b: { c: null } });\nconsole.error(new Error('boom'));",
    );
    const msgs = await w.settled();
    expect(msgs).toEqual([
      { k: 'out', s: 'out', t: "hi 2 [ 1, 'a' ] { b: { c: null } }" },
      { k: 'out', s: 'err', t: 'Error: boom' },
      { k: 'done' },
    ]);
  });

  it('removes networking, storage, workers and the message port, including from the prototype', async () => {
    const w = startWorker(`
      const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'navigator', 'importScripts', 'postMessage'];
      console.log(names.map((n) => typeof self[n]).join(','));
      console.log(typeof fetch, typeof Object.getPrototypeOf(self).fetch, typeof Object.getPrototypeOf(self).importScripts);
      self.fetch = () => 1;
      console.log(delete self.fetch, typeof self.fetch);
      try { fetch('https://example.com'); } catch (e) { console.log(e.name); }
    `);
    await w.settled();
    expect(w.out()).toEqual([
      Array(11).fill('undefined').join(','),
      'undefined undefined undefined',
      'false undefined',
      'TypeError',
    ]);
    expect(w.reached).toEqual([]);
  });

  it('cannot see the app: no require, process, window or app globals', async () => {
    (globalThis as Record<string, unknown>).__emeraldAppSecret = 'secret';
    try {
      const w = startWorker(
        "console.log([typeof require, typeof process, typeof window, typeof document, typeof __emeraldAppSecret, typeof global, typeof ReactNativeWebView, typeof __emeraldSandbox].join(','))",
      );
      await w.settled();
      expect(w.out()).toEqual([Array(8).fill('undefined').join(',')]);
    } finally {
      delete (globalThis as Record<string, unknown>).__emeraldAppSecret;
    }
  });

  it('waits for timers and top-level await before reporting done', async () => {
    const w = startWorker(`
      await new Promise((r) => setTimeout(r, 5));
      console.log('after await');
      let n = 0;
      const id = setInterval(() => { n += 1; console.log('tick', n); if (n === 3) clearInterval(id); }, 2);
      setTimeout(() => console.log('timeout'), 1);
    `);
    const msgs = await w.settled();
    expect(w.out()).toEqual(
      expect.arrayContaining(['after await', 'tick 1', 'tick 2', 'tick 3', 'timeout']),
    );
    expect(msgs[msgs.length - 1]).toEqual({ k: 'done' });
  });

  it('reports a thrown error with the line in the user code', async () => {
    const w = startWorker("const a = 1;\nconsole.log('before');\nnull.x;\nconsole.log('never');");
    const msgs = await w.settled();
    expect(w.out()).toEqual(['before']);
    const err = msgs.find((m) => m.k === 'error')!;
    expect(err.m).toMatch(/^TypeError: /);
    expect(err.l).toBe(3);
  });

  it('reports errors thrown in timers and unawaited rejections of awaited work', async () => {
    const w = startWorker("setTimeout(() => { throw new RangeError('late'); }, 1);");
    const msgs = await w.settled();
    expect(msgs.find((m) => m.k === 'error')).toMatchObject({ m: 'RangeError: late' });
  });

  it('stops sending output past the budget and says so', async () => {
    const w = startWorker("for (let i = 0; i < 10000; i++) console.log('line ' + i);", {
      ...DEFAULT_LIMITS,
      outputLines: 10,
    });
    const msgs = await w.settled();
    expect(msgs.filter((m) => m.k === 'out')).toHaveLength(10);
    expect(msgs.filter((m) => m.k === 'limit')).toHaveLength(1);
    // Nothing more is sent after the limit, not even "done".
    expect(msgs[msgs.length - 1]).toEqual({ k: 'limit' });
  });

  it('cuts a single huge write at the character budget', async () => {
    const w = startWorker("console.log('x'.repeat(5000))", {
      ...DEFAULT_LIMITS,
      outputChars: 1_000,
    });
    await w.settled();
    expect(w.out().join('')).toHaveLength(1_000);
  });

  it('prints awkward values without throwing', async () => {
    const w = startWorker(`
      const a = { name: 'a' }; a.self = a;
      console.log(a);
      console.log(new Map([[1, 'x']]), new Set([2]), -0, 10n, Symbol('s'), function named() {}, undefined, null, new Date(0));
      console.log({ get boom() { throw new Error('getter'); } });
    `);
    await w.settled();
    expect(w.out()).toEqual([
      "{ name: 'a', self: [Circular] }",
      "Map(1) { 1 => 'x' } Set(1) { 2 } -0 10n Symbol(s) [Function: named] undefined null 1970-01-01T00:00:00.000Z",
      '[Unprintable]',
    ]);
  });

  it('runs only through importScripts after the lockdown: a syntax error stops before any output', () => {
    // The error comes from the worker's own realm, so compare by name rather than constructor.
    let thrown: unknown;
    try {
      startWorker('console.log(1);\nconst = ;');
    } catch (e) {
      thrown = e;
    }
    expect((thrown as Error).name).toBe('SyntaxError');
  });
});
