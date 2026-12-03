/**
 * Messages between the app and the code sandbox page.
 *
 * The app never evaluates the code it sends. The page runs it in a dedicated
 * Web Worker inside a hidden WebView (or a sandboxed iframe on web). Every
 * message coming back is untrusted text: it is parsed and validated here
 * before the app looks at it, and anything malformed is dropped.
 */

export type RunLimits = {
  /** Wall-clock budget for one run, including timers it schedules. */
  timeMs: number;
  /** Total characters of output kept before the run is stopped. */
  outputChars: number;
  /** Total lines of output kept before the run is stopped. */
  outputLines: number;
};

export const DEFAULT_LIMITS: RunLimits = { timeMs: 5_000, outputChars: 64_000, outputLines: 2_000 };
export const LIMIT_BOUNDS = {
  timeMs: [250, 60_000],
  outputChars: [1_000, 256_000],
  outputLines: [10, 10_000],
} as const satisfies Record<keyof RunLimits, readonly [number, number]>;
export const TIME_CHOICES = [5_000, 15_000, 60_000] as const;

/** Largest program the app will send to the sandbox. */
export const MAX_CODE_CHARS = 100_000;
/** Extra time the app waits past the page's own limit before it destroys the sandbox. */
export const WATCHDOG_GRACE_MS = 1_500;
/** How long Stop waits for the page to confirm before the sandbox is destroyed. */
export const STOP_GRACE_MS = 1_000;
/** How long the app waits for a fresh sandbox to report it is ready. */
export const BOOT_TIMEOUT_MS = 8_000;

export function clampLimits(l: Partial<RunLimits>): RunLimits {
  const pick = (k: keyof RunLimits) => {
    const v = l[k];
    const [lo, hi] = LIMIT_BOUNDS[k];
    return typeof v === 'number' && Number.isFinite(v)
      ? Math.min(hi, Math.max(lo, Math.round(v)))
      : DEFAULT_LIMITS[k];
  };
  return {
    timeMs: pick('timeMs'),
    outputChars: pick('outputChars'),
    outputLines: pick('outputLines'),
  };
}

// App -> page ----------------------------------------------------------------

export type SandboxCommand =
  | { type: 'run'; runId: string; language: 'javascript'; code: string; limits: RunLimits }
  | { type: 'stop'; runId: string };

// Page -> app ----------------------------------------------------------------

export type OutputStream = 'out' | 'err' | 'info';
export type OutputChunk = { stream: OutputStream; text: string };
export type RunStatus =
  'ok' | 'error' | 'timeout' | 'cancelled' | 'output-limit' | 'unavailable' | 'crashed';
export type RunError = { message: string; line?: number };

export type SandboxEvent =
  | { type: 'ready'; worker: boolean }
  | { type: 'started'; runId: string }
  | { type: 'output'; runId: string; chunks: OutputChunk[] }
  | {
      type: 'end';
      runId: string;
      status: Exclude<RunStatus, 'crashed'>;
      error?: RunError;
      durationMs: number;
      truncated: boolean;
    };

const STREAMS: readonly string[] = ['out', 'err', 'info'];
const END_STATUSES: readonly string[] = [
  'ok',
  'error',
  'timeout',
  'cancelled',
  'output-limit',
  'unavailable',
];
const MAX_EVENT_CHARS = 512_000;
const MAX_CHUNKS = 1_000;
const MAX_MESSAGE = 2_000;

function isRunId(x: unknown): x is string {
  return typeof x === 'string' && x.length > 0 && x.length <= 64;
}

function readError(x: unknown): RunError | undefined | null {
  if (x === undefined || x === null) return undefined;
  if (typeof x !== 'object') return null;
  const e = x as { message?: unknown; line?: unknown };
  if (typeof e.message !== 'string') return null;
  const out: RunError = { message: e.message.slice(0, MAX_MESSAGE) };
  if (typeof e.line === 'number' && Number.isInteger(e.line) && e.line > 0) out.line = e.line;
  return out;
}

/** Parses one raw message from the sandbox page. Returns null for anything unexpected. */
export function parseSandboxEvent(raw: unknown): SandboxEvent | null {
  if (typeof raw !== 'string' || raw.length > MAX_EVENT_CHARS) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.type) {
    case 'ready':
      return { type: 'ready', worker: o.worker === true };
    case 'started':
      return isRunId(o.runId) ? { type: 'started', runId: o.runId } : null;
    case 'output': {
      if (!isRunId(o.runId) || !Array.isArray(o.chunks) || o.chunks.length > MAX_CHUNKS)
        return null;
      const chunks: OutputChunk[] = [];
      for (const c of o.chunks) {
        if (!c || typeof c !== 'object') return null;
        const { stream, text } = c as { stream?: unknown; text?: unknown };
        if (typeof stream !== 'string' || !STREAMS.includes(stream) || typeof text !== 'string')
          return null;
        chunks.push({ stream: stream as OutputStream, text });
      }
      return { type: 'output', runId: o.runId, chunks };
    }
    case 'end': {
      if (!isRunId(o.runId) || typeof o.status !== 'string' || !END_STATUSES.includes(o.status))
        return null;
      const error = readError(o.error);
      if (error === null) return null;
      const durationMs =
        typeof o.durationMs === 'number' && Number.isFinite(o.durationMs) && o.durationMs >= 0
          ? o.durationMs
          : 0;
      return {
        type: 'end',
        runId: o.runId,
        status: o.status as Exclude<RunStatus, 'crashed'>,
        ...(error ? { error } : {}),
        durationMs,
        truncated: o.truncated === true,
      };
    }
    default:
      return null;
  }
}

/**
 * JavaScript for `WebView.injectJavaScript` that hands one command to the
 * page. The command travels as a JSON string literal and is parsed by the
 * page, so no part of the user's code is ever spliced into script source.
 */
export function injectionFor(cmd: SandboxCommand): string {
  const literal = JSON.stringify(JSON.stringify(cmd)).replace(
    /[\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16)}`,
  );
  return `window.__emeraldSandbox && window.__emeraldSandbox.receive(${literal});true;`;
}
