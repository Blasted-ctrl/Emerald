/**
 * @jest-environment node
 */
import * as vm from 'node:vm';

import {
  clampLimits,
  DEFAULT_LIMITS,
  injectionFor,
  LIMIT_BOUNDS,
  parseSandboxEvent,
} from '@/features/code/sandbox/protocol';

describe('sandbox protocol', () => {
  it('accepts well-formed events', () => {
    expect(parseSandboxEvent('{"type":"ready","worker":true}')).toEqual({
      type: 'ready',
      worker: true,
    });
    expect(
      parseSandboxEvent(
        JSON.stringify({ type: 'output', runId: 'r1', chunks: [{ stream: 'err', text: 'x' }] }),
      ),
    ).toEqual({
      type: 'output',
      runId: 'r1',
      chunks: [{ stream: 'err', text: 'x' }],
    });
    expect(
      parseSandboxEvent(
        JSON.stringify({
          type: 'end',
          runId: 'r1',
          status: 'error',
          error: { message: 'boom', line: 3 },
          durationMs: 4,
          truncated: false,
        }),
      ),
    ).toEqual({
      type: 'end',
      runId: 'r1',
      status: 'error',
      error: { message: 'boom', line: 3 },
      durationMs: 4,
      truncated: false,
    });
  });

  it('drops anything malformed or unexpected', () => {
    const bad = [
      'not json',
      '42',
      'null',
      { type: 'ready' },
      JSON.stringify({ type: 'exec', code: 'x' }),
      JSON.stringify({ type: 'output', runId: 'r1', chunks: [{ stream: 'html', text: 'x' }] }),
      JSON.stringify({ type: 'output', runId: 'r1', chunks: 'x' }),
      JSON.stringify({ type: 'output', runId: '', chunks: [] }),
      JSON.stringify({ type: 'end', runId: 'r1', status: 'crashed' }),
      JSON.stringify({ type: 'end', runId: 'r1', status: 'ok', error: 'x' }),
      JSON.stringify({ type: 'started', runId: 'x'.repeat(65) }),
      'x'.repeat(600_000),
    ];
    for (const raw of bad) expect(parseSandboxEvent(raw)).toBeNull();
  });

  it('clamps limits into their bounds', () => {
    expect(clampLimits({})).toEqual(DEFAULT_LIMITS);
    expect(clampLimits({ timeMs: 1, outputChars: 1e9, outputLines: Number.NaN })).toEqual({
      timeMs: LIMIT_BOUNDS.timeMs[0],
      outputChars: LIMIT_BOUNDS.outputChars[1],
      outputLines: DEFAULT_LIMITS.outputLines,
    });
  });

  it('passes code to the page as data, never as script', () => {
    const hostile = "'); alert(1); ('  </script>`${x}`\\";
    const script = injectionFor({
      type: 'run',
      runId: 'r1',
      language: 'javascript',
      code: hostile,
      limits: DEFAULT_LIMITS,
    });
    const received: unknown[] = [];
    const ran: string[] = [];
    const ctx = vm.createContext({
      window: { __emeraldSandbox: { receive: (s: string) => received.push(JSON.parse(s)) } },
      alert: () => ran.push('alert'),
    });
    expect(vm.runInContext(script, ctx)).toBe(true);
    expect(ran).toEqual([]);
    expect(received).toEqual([
      { type: 'run', runId: 'r1', language: 'javascript', code: hostile, limits: DEFAULT_LIMITS },
    ]);
  });
});
