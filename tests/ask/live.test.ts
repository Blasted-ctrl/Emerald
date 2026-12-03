/**
 * @jest-environment node
 */
import { LiveScheduler, sendGate, type Gate, type LiveDeps, type LiveSegment } from '@/features/ask/live';

type Timer = { fn: () => void; at: number; id: number };

function harness(opts: { strokes?: string[]; gate?: Gate; check?: LiveDeps['check'] } = {}) {
  const clock = { t: 0 };
  let timers: Timer[] = [];
  let nextId = 1;
  const strokes = { ids: opts.strokes ?? ['s1', 's2', 's3', 's4'] };
  const checks: { pageId: string; segment: LiveSegment; signal: AbortSignal }[] = [];
  const deps: LiveDeps = {
    now: () => clock.t,
    setTimer: (fn, ms) => {
      const t = { fn, at: clock.t + ms, id: nextId++ };
      timers.push(t);
      return t.id;
    },
    clearTimer: (h) => {
      timers = timers.filter((t) => t.id !== h);
    },
    segment: async (_pageId, checked) => {
      const ids = strokes.ids.filter((id) => !checked.has(id));
      return ids.length ? { strokeIds: ids, bbox: { minX: 0, minY: 0, maxX: 10, maxY: 10 } } : null;
    },
    gate: () => opts.gate ?? { ok: true },
    check:
      opts.check ??
      (async (pageId, segment, signal) => {
        checks.push({ pageId, segment, signal });
      }),
  };
  /** Moves the clock forward and fires due timers. */
  const advance = async (ms: number) => {
    clock.t += ms;
    const due = timers.filter((t) => t.at <= clock.t);
    timers = timers.filter((t) => t.at > clock.t);
    for (const t of due) t.fn();
    for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(() => r()));
  };
  return { clock, deps, strokes, checks, advance, pending: () => timers.length };
}

const cfg = { delayMs: 8_000, minStrokes: 4, maxPerHour: 2 };

describe('LiveScheduler', () => {
  it('waits for a pause in writing before checking (debounce)', async () => {
    const h = harness();
    const s = new LiveScheduler(cfg, h.deps);
    s.touch('p1');
    await h.advance(5_000);
    s.touch('p1'); // still writing
    await h.advance(5_000);
    expect(h.checks).toHaveLength(0);
    await h.advance(3_000);
    expect(h.checks).toHaveLength(1);
    expect(h.checks[0]!.segment.strokeIds).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('ignores segments that are too small and never checks the same strokes twice', async () => {
    const h = harness({ strokes: ['a', 'b'] });
    const s = new LiveScheduler(cfg, h.deps);
    expect(await s.fire('p1')).toBe('skipped');
    h.strokes.ids = ['a', 'b', 'c', 'd'];
    expect(await s.fire('p1')).toBe('sent');
    // Those strokes are now checked; nothing new on the page.
    expect(await s.fire('p1')).toBe('skipped');
    expect(h.checks).toHaveLength(1);
  });

  it('skips strokes that were on the page before live assistance started', async () => {
    const h = harness();
    const s = new LiveScheduler(cfg, h.deps);
    s.markChecked('p1', ['s1', 's2', 's3', 's4']);
    expect(await s.fire('p1')).toBe('skipped');
  });

  it('new ink cancels a check in flight', async () => {
    let seen: AbortSignal | null = null;
    let finish: () => void = () => undefined;
    const h = harness({
      check: (_p, _s, signal) =>
        new Promise<void>((resolve) => {
          seen = signal;
          finish = resolve;
        }),
    });
    const s = new LiveScheduler(cfg, h.deps);
    const result = s.fire('p1');
    await new Promise<void>((r) => setImmediate(() => r()));
    expect(seen).not.toBeNull();
    s.touch('p1');
    expect(seen!.aborted).toBe(true);
    finish();
    expect(await result).toBe('cancelled');
    // The same strokes are checked again once the writer pauses.
    let again = 0;
    h.deps.check = async () => {
      again++;
    };
    await h.advance(8_000);
    expect(again).toBe(1);
  });

  it('stops at the hourly limit', async () => {
    const h = harness();
    const statuses: string[] = [];
    const s = new LiveScheduler(cfg, { ...h.deps, onStatus: (st) => statuses.push(st.state) });
    expect(await s.fire('p1')).toBe('sent');
    h.strokes.ids = [...h.strokes.ids, 'e', 'f', 'g', 'h'];
    expect(await s.fire('p1')).toBe('sent');
    h.strokes.ids = [...h.strokes.ids, 'i', 'j', 'k', 'l'];
    expect(s.remaining()).toBe(0);
    expect(await s.fire('p1')).toBe('limited');
    expect(statuses).toContain('limited');
    h.clock.t += 3_600_001;
    expect(await s.fire('p1')).toBe('sent');
  });

  it('sends nothing when the gate is closed', async () => {
    const h = harness({ gate: { ok: false, reason: 'Local only' } });
    const s = new LiveScheduler(cfg, h.deps);
    expect(await s.fire('p1')).toBe('blocked');
    expect(h.checks).toHaveLength(0);
  });

  it('a failed check can be retried and dispose stops everything', async () => {
    const errors: unknown[] = [];
    const h = harness({
      check: async () => {
        throw new Error('offline');
      },
    });
    const s = new LiveScheduler(cfg, { ...h.deps, onError: (e) => errors.push(e) });
    expect(await s.fire('p1')).toBe('failed');
    expect(errors).toHaveLength(1);
    s.touch('p1');
    expect(h.pending()).toBe(1);
    s.dispose();
    expect(h.pending()).toBe(0);
    expect(await s.fire('p1')).toBe('cancelled');
  });
});

describe('sendGate', () => {
  const base = { serverUrl: 'http://192.168.1.5:8787', hasToken: true, privacy: 'any' as const, serverProviders: [] };

  it('requires a connected server', () => {
    expect(sendGate({ ...base, hasToken: false }).ok).toBe(false);
    expect(sendGate({ ...base, serverUrl: '' }).ok).toBe(false);
    expect(sendGate(base).ok).toBe(true);
  });

  it('never sends with Local only unless a local provider is known', () => {
    const local = { capabilities: { local: true } };
    const cloud = { capabilities: { local: false } };
    expect(sendGate({ ...base, privacy: 'local-only', serverProviders: [] }).ok).toBe(false);
    expect(sendGate({ ...base, privacy: 'local-only', serverProviders: [cloud] }).ok).toBe(false);
    expect(sendGate({ ...base, privacy: 'local-only', serverProviders: [cloud, local] }).ok).toBe(true);
  });
});
