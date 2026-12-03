import { hashParts } from '@/features/sources/hash';

/**
 * Live assistance: off by default. When on, a finished piece of handwriting
 * (the writer paused) is checked once, quietly.
 *
 * - Debounce: a check starts only after `delayMs` without new ink on the page.
 * - Completed segments only: the strokes written since the last check form
 *   the segment; fewer than `minStrokes` are ignored.
 * - Dedupe: the same set of strokes is never checked twice.
 * - Cancel stale: new ink on the page aborts a check in flight (the segment
 *   was not finished after all) and restarts the wait.
 * - Usage limit: at most `maxPerHour` checks per rolling hour.
 * - Privacy: nothing is sent unless the send gate allows it (see sendGate).
 */

export type LiveConfig = { delayMs: number; minStrokes: number; maxPerHour: number };

export const LIVE_DEFAULTS: LiveConfig = { delayMs: 8_000, minStrokes: 4, maxPerHour: 12 };

export type LiveSegment = { strokeIds: string[]; bbox: { minX: number; minY: number; maxX: number; maxY: number } };

export type LiveStatus =
  | { state: 'idle' }
  | { state: 'waiting'; pageId: string }
  | { state: 'checking'; pageId: string }
  | { state: 'limited'; until: number }
  | { state: 'blocked'; reason: string };

export type Gate = { ok: true } | { ok: false; reason: string };

export type LiveDeps = {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  /** Strokes on the page written since the last check of that page (ids not in `checked`). */
  segment: (pageId: string, checked: ReadonlySet<string>) => Promise<LiveSegment | null>;
  /** Whether content may be sent right now. */
  gate: () => Gate;
  /** Sends the check; must honour the signal. */
  check: (pageId: string, segment: LiveSegment, signal: AbortSignal) => Promise<void>;
  onStatus?: (status: LiveStatus) => void;
  onError?: (error: unknown) => void;
};

type ConnectionLike = {
  serverUrl: string;
  hasToken: boolean;
  privacy: 'any' | 'local-only';
  serverProviders: readonly { capabilities: { local: boolean; vision?: boolean; embeddings?: boolean } }[];
};

/**
 * sendGate plus a capability the work needs. Providers the privacy setting
 * rules out do not count. When the server's providers are unknown (never
 * checked) only the privacy rule applies and the server decides.
 */
export function featureGate(conn: ConnectionLike, need: 'vision' | 'embeddings'): Gate {
  const base = sendGate(conn);
  if (!base.ok) return base;
  if (!conn.serverProviders.length) return base;
  const pool = conn.privacy === 'local-only' ? conn.serverProviders.filter((p) => p.capabilities.local) : conn.serverProviders;
  if (pool.some((p) => p.capabilities[need] === true)) return base;
  return {
    ok: false,
    reason:
      need === 'embeddings'
        ? 'No model on your AI server makes embeddings (OpenAI, Gemini, or Ollama with OLLAMA_EMBEDDING_MODEL). Keyword search still works.'
        : 'No model on your AI server can read images.',
  };
}

/**
 * Whether page content may leave the device. With "Local only" it may only
 * when the server is known to have a local model; when that is unknown (the
 * connection was never checked) nothing is sent.
 */
export function sendGate(conn: ConnectionLike): Gate {
  if (!conn.serverUrl || !conn.hasToken) return { ok: false, reason: 'Connect the AI server in Settings first.' };
  if (conn.privacy === 'local-only' && !conn.serverProviders.some((p) => p.capabilities.local)) {
    return {
      ok: false,
      reason: 'Local only is on and your server has no local model set up, so nothing is sent. Check the connection in Settings after adding one.',
    };
  }
  return { ok: true };
}

export class LiveScheduler {
  private timers = new Map<string, unknown>();
  private inFlight: { pageId: string; controller: AbortController } | null = null;
  private checked = new Map<string, Set<string>>();
  private lastKey = new Map<string, string>();
  private sent: number[] = [];
  private disposed = false;

  constructor(
    private cfg: LiveConfig,
    private deps: LiveDeps,
  ) {}

  /** Call whenever ink on a page changed. */
  touch(pageId: string): void {
    if (this.disposed) return;
    // New ink means the segment being checked was not finished: drop that check.
    if (this.inFlight?.pageId === pageId) {
      this.inFlight.controller.abort();
      this.inFlight = null;
    }
    const prev = this.timers.get(pageId);
    if (prev !== undefined) this.deps.clearTimer(prev);
    this.timers.set(
      pageId,
      this.deps.setTimer(() => {
        this.timers.delete(pageId);
        void this.fire(pageId);
      }, this.cfg.delayMs),
    );
    this.status({ state: 'waiting', pageId });
  }

  /** Strokes already on the page when live assistance starts are not checked. */
  markChecked(pageId: string, strokeIds: readonly string[]): void {
    const set = this.checked.get(pageId) ?? new Set<string>();
    for (const id of strokeIds) set.add(id);
    this.checked.set(pageId, set);
  }

  /** Checks still allowed in the current hour. */
  remaining(): number {
    const hourAgo = this.deps.now() - 3_600_000;
    this.sent = this.sent.filter((t) => t > hourAgo);
    return Math.max(0, this.cfg.maxPerHour - this.sent.length);
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.timers.values()) this.deps.clearTimer(t);
    this.timers.clear();
    this.inFlight?.controller.abort();
    this.inFlight = null;
  }

  /** Runs the check for a page now (the debounce elapsed). Exposed for tests. */
  async fire(pageId: string): Promise<'sent' | 'skipped' | 'duplicate' | 'limited' | 'blocked' | 'cancelled' | 'failed'> {
    if (this.disposed) return 'cancelled';
    const gate = this.deps.gate();
    if (!gate.ok) {
      this.status({ state: 'blocked', reason: gate.reason });
      return 'blocked';
    }
    const checked = this.checked.get(pageId) ?? new Set<string>();
    const segment = await this.deps.segment(pageId, checked);
    if (this.disposed || this.timers.has(pageId)) return 'cancelled'; // more ink arrived meanwhile
    if (!segment || segment.strokeIds.length < this.cfg.minStrokes) {
      this.status({ state: 'idle' });
      return 'skipped';
    }
    const key = hashParts([...segment.strokeIds].sort());
    if (this.lastKey.get(pageId) === key) {
      this.status({ state: 'idle' });
      return 'duplicate';
    }
    if (this.remaining() <= 0) {
      this.status({ state: 'limited', until: (this.sent[0] ?? this.deps.now()) + 3_600_000 });
      return 'limited';
    }
    const controller = new AbortController();
    this.inFlight = { pageId, controller };
    this.sent.push(this.deps.now());
    this.lastKey.set(pageId, key);
    this.status({ state: 'checking', pageId });
    try {
      await this.deps.check(pageId, segment, controller.signal);
      if (controller.signal.aborted) {
        // Stale: allow the same strokes to be checked again once finished.
        this.lastKey.delete(pageId);
        return 'cancelled';
      }
      this.markChecked(pageId, segment.strokeIds);
      this.status({ state: 'idle' });
      return 'sent';
    } catch (e) {
      if (controller.signal.aborted) {
        this.lastKey.delete(pageId);
        return 'cancelled';
      }
      this.lastKey.delete(pageId);
      this.deps.onError?.(e);
      this.status({ state: 'idle' });
      return 'failed';
    } finally {
      if (this.inFlight?.controller === controller) this.inFlight = null;
    }
  }

  private status(s: LiveStatus) {
    if (!this.disposed) this.deps.onStatus?.(s);
  }
}
