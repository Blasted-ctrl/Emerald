import { LANGUAGES, type CodeLanguage } from '../languages';

import {
  BOOT_TIMEOUT_MS,
  clampLimits,
  MAX_CODE_CHARS,
  parseSandboxEvent,
  STOP_GRACE_MS,
  WATCHDOG_GRACE_MS,
  type OutputStream,
  type RunError,
  type RunLimits,
  type RunStatus,
  type SandboxCommand,
} from './protocol';

/**
 * The app's side of the sandbox: one session per editor screen.
 *
 * It sends commands, validates every event that comes back, keeps the
 * console output within the same limits the page applies, and runs its own
 * watchdog. If the page does not finish a run in time, or does not confirm
 * a Stop, the session asks the host to destroy the WebView and boot a new
 * one (`generation` changes, and the frame is remounted under a new key).
 *
 * The session only ever runs code from `run()`, which the screen calls from
 * the Run button. Nothing runs on load, on paste or on import.
 */

export type SessionPhase = 'booting' | 'ready' | 'running' | 'stopping' | 'failed';
export type OutputLine = { stream: OutputStream | 'system'; text: string };
export type RunResult = {
  status: RunStatus;
  error?: RunError;
  durationMs: number;
  truncated: boolean;
};

export type SessionState = {
  phase: SessionPhase;
  /** Bumped to remount (destroy and recreate) the sandbox frame. */
  generation: number;
  output: OutputLine[];
  result: RunResult | null;
  /** Why the sandbox cannot run code, when phase is 'failed'. */
  problem: string | null;
};

export type SandboxTransport = { send: (cmd: SandboxCommand) => void };

type Timers = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
};

type Options = {
  limits?: Partial<RunLimits>;
  timers?: Timers;
  now?: () => number;
};

let runSeq = 0;
function newRunId(): string {
  runSeq = (runSeq + 1) % 1_000_000;
  return `r${Date.now().toString(36)}${runSeq.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function countLines(t: string): number {
  let n = 1;
  for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) n += 1;
  return n;
}

export class SandboxSession {
  private state: SessionState = {
    phase: 'booting',
    generation: 0,
    output: [],
    result: null,
    problem: null,
  };
  private listeners = new Set<() => void>();
  private transport: SandboxTransport | null = null;
  private limits: RunLimits;
  private readonly timers: Timers;
  private readonly now: () => number;
  private runId: string | null = null;
  private startedAt = 0;
  private chars = 0;
  private lines = 0;
  private truncated = false;
  private watchdog: unknown = null;
  private stopTimer: unknown = null;
  private bootTimer: unknown = null;
  private disposed = false;

  constructor(options: Options = {}) {
    this.limits = clampLimits(options.limits ?? {});
    this.timers = options.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    };
    this.now = options.now ?? Date.now;
    this.armBoot();
  }

  // ---- store -----------------------------------------------------------------

  getState = (): SessionState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  // ---- wiring ----------------------------------------------------------------

  attach(transport: SandboxTransport | null): void {
    this.transport = transport;
  }

  setLimits(limits: Partial<RunLimits>): void {
    this.limits = clampLimits({ ...this.limits, ...limits });
  }

  getLimits(): RunLimits {
    return this.limits;
  }

  /** Every message from the page goes through here; malformed ones are ignored. */
  handleMessage(raw: unknown): void {
    if (this.disposed) return;
    const ev = parseSandboxEvent(raw);
    if (!ev) return;
    switch (ev.type) {
      case 'ready':
        if (this.state.phase !== 'booting') return;
        this.clear('bootTimer');
        if (!ev.worker) {
          this.set({
            phase: 'failed',
            problem:
              'This device’s WebView cannot start isolated workers, so code is not run here.',
          });
          return;
        }
        this.set({ phase: 'ready', problem: null });
        return;
      case 'started':
        return;
      case 'output':
        if (ev.runId !== this.runId) return;
        this.append(ev.chunks);
        return;
      case 'end':
        if (ev.runId !== this.runId) return;
        this.finish({
          status: ev.status,
          error: ev.error,
          durationMs: ev.durationMs,
          truncated: ev.truncated || this.truncated,
        });
        return;
    }
  }

  /** The WebView's renderer died (out of memory, killed by the system). */
  handleCrash(): void {
    if (this.disposed) return;
    if (this.runId) {
      this.finish({
        status: 'crashed',
        error: { message: 'The sandbox crashed or ran out of memory. It has been restarted.' },
        durationMs: this.now() - this.startedAt,
        truncated: this.truncated,
      });
    }
    this.reset();
  }

  // ---- commands --------------------------------------------------------------

  /** Starts a run. Returns false (and runs nothing) unless the sandbox is idle and the language can run. */
  run(code: string, language: CodeLanguage): boolean {
    if (this.disposed || this.state.phase !== 'ready' || !this.transport) return false;
    if (!LANGUAGES[language].runnable) {
      this.set({
        output: [],
        result: {
          status: 'unavailable',
          error: {
            message: LANGUAGES[language].unavailableReason ?? 'This language cannot run here.',
          },
          durationMs: 0,
          truncated: false,
        },
      });
      return false;
    }
    if (code.length > MAX_CODE_CHARS) {
      this.set({
        output: [],
        result: {
          status: 'error',
          error: { message: 'The program is too long to run.' },
          durationMs: 0,
          truncated: false,
        },
      });
      return false;
    }
    const runId = newRunId();
    this.runId = runId;
    this.startedAt = this.now();
    this.chars = 0;
    this.lines = 0;
    this.truncated = false;
    this.set({ phase: 'running', output: [], result: null });
    this.watchdog = this.timers.setTimeout(() => {
      if (this.runId !== runId) return;
      this.finish({
        status: 'timeout',
        error: { message: 'The sandbox stopped responding, so it was shut down and restarted.' },
        durationMs: this.now() - this.startedAt,
        truncated: this.truncated,
      });
      this.reset();
    }, this.limits.timeMs + WATCHDOG_GRACE_MS);
    this.transport.send({ type: 'run', runId, language: 'javascript', code, limits: this.limits });
    return true;
  }

  /** Cancels the current run. If the page does not confirm quickly, the sandbox is destroyed. */
  stop(): void {
    const runId = this.runId;
    if (!runId || this.state.phase !== 'running') return;
    this.set({ phase: 'stopping' });
    this.transport?.send({ type: 'stop', runId });
    this.stopTimer = this.timers.setTimeout(() => {
      if (this.runId !== runId) return;
      this.finish({
        status: 'cancelled',
        durationMs: this.now() - this.startedAt,
        truncated: this.truncated,
      });
      this.reset();
    }, STOP_GRACE_MS);
  }

  /** Destroys the sandbox frame and boots a new one. */
  reset(): void {
    if (this.disposed) return;
    this.runId = null;
    this.clear('watchdog');
    this.clear('stopTimer');
    this.set({ phase: 'booting', generation: this.state.generation + 1, problem: null });
    this.armBoot();
  }

  clearOutput(): void {
    if (this.state.phase === 'running' || this.state.phase === 'stopping') return;
    this.set({ output: [], result: null });
  }

  dispose(): void {
    this.disposed = true;
    this.runId = null;
    this.clear('watchdog');
    this.clear('stopTimer');
    this.clear('bootTimer');
    this.transport = null;
    this.listeners.clear();
  }

  // ---- internals -------------------------------------------------------------

  private armBoot(): void {
    this.clear('bootTimer');
    const generation = this.state.generation;
    this.bootTimer = this.timers.setTimeout(() => {
      if (this.state.phase === 'booting' && this.state.generation === generation) {
        this.set({
          phase: 'failed',
          problem: 'The sandbox did not start. Try again, or restart the app.',
        });
      }
    }, BOOT_TIMEOUT_MS);
  }

  private clear(key: 'watchdog' | 'stopTimer' | 'bootTimer'): void {
    if (this[key] !== null) {
      this.timers.clearTimeout(this[key]);
      this[key] = null;
    }
  }

  /** Applies the same output budget as the page, in case the page misbehaves. */
  private append(chunks: { stream: OutputStream; text: string }[]): void {
    if (this.truncated) return;
    const added: OutputLine[] = [];
    for (const c of chunks) {
      const roomChars = this.limits.outputChars - this.chars;
      const roomLines = this.limits.outputLines - this.lines;
      if (roomChars <= 0 || roomLines <= 0) {
        this.truncated = true;
        break;
      }
      let text = c.text;
      if (countLines(text) > roomLines) {
        text = text.split('\n').slice(0, roomLines).join('\n');
        this.truncated = true;
      }
      if (text.length > roomChars) {
        text = text.slice(0, roomChars);
        this.truncated = true;
      }
      this.chars += text.length;
      this.lines += countLines(text);
      added.push({ stream: c.stream, text });
      if (this.truncated) break;
    }
    if (added.length) this.set({ output: [...this.state.output, ...added] });
    if (this.truncated && this.runId && this.state.phase === 'running') this.stop();
  }

  private finish(result: RunResult): void {
    this.runId = null;
    this.clear('watchdog');
    this.clear('stopTimer');
    const output = result.truncated
      ? [
          ...this.state.output,
          {
            stream: 'system' as const,
            text: `Output stopped at the limit (${this.limits.outputLines.toLocaleString('en')} lines or ${this.limits.outputChars.toLocaleString('en')} characters).`,
          },
        ]
      : this.state.output;
    this.set({ phase: this.state.phase === 'failed' ? 'failed' : 'ready', output, result });
  }
}
