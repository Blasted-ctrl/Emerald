/**
 * @jest-environment node
 */
import {
  BOOT_TIMEOUT_MS,
  DEFAULT_LIMITS,
  STOP_GRACE_MS,
  WATCHDOG_GRACE_MS,
  type SandboxCommand,
} from '@/features/code/sandbox/protocol';
import { SandboxSession } from '@/features/code/sandbox/session';

const ev = (o: unknown) => JSON.stringify(o);

function ready(options: ConstructorParameters<typeof SandboxSession>[0] = {}) {
  const sent: SandboxCommand[] = [];
  const session = new SandboxSession(options);
  session.attach({ send: (c) => sent.push(c) });
  session.handleMessage(ev({ type: 'ready', worker: true }));
  return { session, sent };
}

function runId(sent: SandboxCommand[]): string {
  const run = sent.find((c) => c.type === 'run');
  if (!run) throw new Error('no run sent');
  return run.runId;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('sandbox session', () => {
  it('sends nothing until Run, and nothing before the sandbox is ready', () => {
    const sent: SandboxCommand[] = [];
    const s = new SandboxSession();
    s.attach({ send: (c) => sent.push(c) });
    expect(s.run('console.log(1)', 'javascript')).toBe(false);
    s.handleMessage(ev({ type: 'ready', worker: true }));
    jest.advanceTimersByTime(60_000);
    expect(sent).toEqual([]);
    expect(s.getState().phase).toBe('ready');
  });

  it('runs, collects output and finishes', () => {
    const { session, sent } = ready();
    expect(session.run('console.log(1)', 'javascript')).toBe(true);
    expect(sent).toEqual([
      {
        type: 'run',
        runId: expect.any(String),
        language: 'javascript',
        code: 'console.log(1)',
        limits: DEFAULT_LIMITS,
      },
    ]);
    expect(session.getState().phase).toBe('running');
    const id = runId(sent);
    session.handleMessage(
      ev({ type: 'output', runId: id, chunks: [{ stream: 'out', text: '1' }] }),
    );
    session.handleMessage(
      ev({ type: 'output', runId: 'someone-else', chunks: [{ stream: 'out', text: 'spoof' }] }),
    );
    session.handleMessage('garbage');
    session.handleMessage(
      ev({ type: 'end', runId: id, status: 'ok', durationMs: 3, truncated: false }),
    );
    const st = session.getState();
    expect(st.phase).toBe('ready');
    expect(st.output).toEqual([{ stream: 'out', text: '1' }]);
    expect(st.result).toEqual({ status: 'ok', durationMs: 3, truncated: false });
    // The watchdog was cleared: no reset later.
    jest.advanceTimersByTime(60_000);
    expect(session.getState().generation).toBe(0);
  });

  it('destroys and reboots the sandbox when the page stops answering', () => {
    const { session, sent } = ready({ limits: { timeMs: 1_000 } });
    session.run('while (true) {}', 'javascript');
    jest.advanceTimersByTime(1_000 + WATCHDOG_GRACE_MS - 1);
    expect(session.getState().phase).toBe('running');
    jest.advanceTimersByTime(1);
    const st = session.getState();
    expect(st.result?.status).toBe('timeout');
    expect(st.generation).toBe(1);
    expect(st.phase).toBe('booting');
    // A late end from the old page is ignored.
    session.handleMessage(
      ev({ type: 'end', runId: runId(sent), status: 'ok', durationMs: 1, truncated: false }),
    );
    expect(session.getState().result?.status).toBe('timeout');
  });

  it('Stop asks the page first, then destroys the sandbox if it does not confirm', () => {
    const { session, sent } = ready();
    session.run('x', 'javascript');
    session.stop();
    expect(sent[1]).toEqual({ type: 'stop', runId: runId(sent) });
    expect(session.getState().phase).toBe('stopping');
    jest.advanceTimersByTime(STOP_GRACE_MS);
    expect(session.getState()).toMatchObject({
      phase: 'booting',
      generation: 1,
      result: { status: 'cancelled' },
    });
  });

  it('Stop confirmed by the page keeps the same sandbox', () => {
    const { session, sent } = ready();
    session.run('x', 'javascript');
    session.stop();
    session.handleMessage(
      ev({
        type: 'end',
        runId: runId(sent),
        status: 'cancelled',
        durationMs: 10,
        truncated: false,
      }),
    );
    jest.advanceTimersByTime(STOP_GRACE_MS * 2);
    expect(session.getState()).toMatchObject({
      phase: 'ready',
      generation: 0,
      result: { status: 'cancelled' },
    });
  });

  it('enforces the output budget itself if the page sends too much', () => {
    const { session, sent } = ready({ limits: { outputLines: 10 } });
    session.run('x', 'javascript');
    const id = runId(sent);
    session.handleMessage(
      ev({
        type: 'output',
        runId: id,
        chunks: [{ stream: 'out', text: Array(40).fill('l').join('\n') }],
      }),
    );
    const st = session.getState();
    expect(st.output[0]!.text.split('\n')).toHaveLength(10);
    expect(sent[sent.length - 1]).toEqual({ type: 'stop', runId: id });
    session.handleMessage(
      ev({ type: 'end', runId: id, status: 'output-limit', durationMs: 1, truncated: true }),
    );
    expect(session.getState().output[session.getState().output.length - 1]).toMatchObject({
      stream: 'system',
    });
  });

  it('reports a crashed renderer and boots a new one', () => {
    const { session } = ready();
    session.run('x', 'javascript');
    session.handleCrash();
    expect(session.getState()).toMatchObject({
      phase: 'booting',
      generation: 1,
      result: { status: 'crashed' },
    });
  });

  it('does not run Python and sends nothing for it', () => {
    const { session, sent } = ready();
    expect(session.run('print(1)', 'python')).toBe(false);
    expect(sent).toEqual([]);
    expect(session.getState().result).toMatchObject({ status: 'unavailable' });
  });

  it('fails closed when the WebView cannot start workers or never boots', () => {
    const s = new SandboxSession();
    s.handleMessage(ev({ type: 'ready', worker: false }));
    expect(s.getState()).toMatchObject({ phase: 'failed' });
    expect(s.run('x', 'javascript')).toBe(false);

    const t = new SandboxSession();
    jest.advanceTimersByTime(BOOT_TIMEOUT_MS);
    expect(t.getState().phase).toBe('failed');
    t.reset();
    expect(t.getState()).toMatchObject({ phase: 'booting', generation: 1 });
  });

  it('rejects oversized programs without sending them', () => {
    const { session, sent } = ready();
    expect(session.run('x'.repeat(100_001), 'javascript')).toBe(false);
    expect(sent).toEqual([]);
  });
});
