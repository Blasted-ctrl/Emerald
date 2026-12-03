import { jobsRepo, type Job } from '@/database/repositories/jobs';
import type { SqlDatabase } from '@/database/types';

/**
 * Runs queued jobs one at a time, most urgent first, in the background of
 * the app. Storage and the queue rules are in jobsRepo; this decides when to
 * run, aborts a job the user cancels, and turns handler outcomes into
 * complete / retry / defer / fail.
 *
 * Handlers receive an AbortSignal (cancel) and a progress callback. They
 * throw JobDeferred to wait without using up an attempt (for example while
 * no AI server is set up) and JobFatal for errors a retry cannot fix.
 */

export class JobDeferred extends Error {
  constructor(
    public waitMs: number,
    message: string,
  ) {
    super(message);
    this.name = 'JobDeferred';
  }
}

export class JobFatal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JobFatal';
  }
}

export type JobContext = {
  job: Job;
  signal: AbortSignal;
  /** Reports progress (0 to 1) with an optional label. */
  progress: (fraction: number, label?: string) => Promise<void>;
};

export type JobHandler = (ctx: JobContext) => Promise<void>;

export type RunnerOptions = {
  getDb: () => SqlDatabase;
  handlers: Record<string, JobHandler>;
  now?: () => number;
  /** Timer functions (injectable for tests). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Called when job state changes (for UI refresh); progress is throttled. */
  onChange?: () => void;
  progressIntervalMs?: number;
};

export type JobRunner = {
  start: () => Promise<void>;
  stop: () => void;
  /** Looks for due work now (call after enqueueing). */
  kick: () => void;
  /** Runs the next due job, if any. Resolves true when one ran. */
  runOnce: () => Promise<boolean>;
  cancel: (id: string) => Promise<boolean>;
  runningId: () => string | null;
};

function messageOf(e: unknown): string {
  return e instanceof Error && e.message ? e.message : typeof e === 'string' ? e : 'The job failed';
}

export function createJobRunner(opts: RunnerOptions): JobRunner {
  const now = opts.now ?? (() => Date.now());
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const progressInterval = opts.progressIntervalMs ?? 500;
  let running: { id: string; controller: AbortController } | null = null;
  let draining: Promise<void> | null = null;
  let again = false;
  let stopped = true;
  let timer: unknown = null;

  const changed = () => {
    try {
      opts.onChange?.();
    } catch {
      // UI refresh must never break the queue
    }
  };

  async function runOnce(): Promise<boolean> {
    const db = opts.getDb();
    const job = await jobsRepo.claimNext(db, now(), Object.keys(opts.handlers));
    if (!job) return false;
    const handler = opts.handlers[job.kind]!;
    const controller = new AbortController();
    running = { id: job.id, controller };
    changed();
    let lastReport = 0;
    try {
      await handler({
        job,
        signal: controller.signal,
        progress: async (fraction, label) => {
          if (controller.signal.aborted) return;
          await jobsRepo.setProgress(db, job.id, fraction, label ?? null, now());
          const t = now();
          if (t - lastReport >= progressInterval) {
            lastReport = t;
            changed();
          }
        },
      });
      // A cancelled job stays cancelled even if its handler finished anyway.
      if (!controller.signal.aborted) await jobsRepo.complete(db, job.id, now());
    } catch (e) {
      if (!controller.signal.aborted) {
        if (e instanceof JobDeferred) await jobsRepo.defer(db, job.id, now() + e.waitMs, e.message, now());
        else await jobsRepo.fail(db, job.id, messageOf(e), now(), { fatal: e instanceof JobFatal });
      }
    } finally {
      running = null;
      changed();
    }
    return true;
  }

  async function scheduleNext() {
    if (stopped) return;
    if (timer !== null) clearTimer(timer);
    timer = null;
    const due = await jobsRepo.nextDueAt(opts.getDb());
    if (due === null || stopped) return;
    timer = setTimer(
      () => {
        timer = null;
        kick();
      },
      Math.max(0, due - now()) + 50,
    );
  }

  async function drain() {
    try {
      while (!stopped && (await runOnce())) {
        // keep going while work is due
      }
    } finally {
      await scheduleNext().catch(() => undefined);
    }
  }

  function kick() {
    if (stopped) return;
    if (draining) {
      again = true;
      return;
    }
    draining = drain()
      .catch(() => undefined)
      .finally(() => {
        draining = null;
        if (again) {
          again = false;
          kick();
        }
      });
  }

  return {
    async start() {
      if (!stopped) return;
      stopped = false;
      await jobsRepo.recoverInterrupted(opts.getDb(), now());
      kick();
    },
    stop() {
      stopped = true;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    kick,
    runOnce,
    async cancel(id) {
      const was = await jobsRepo.cancel(opts.getDb(), id, now());
      if (running?.id === id) running.controller.abort();
      changed();
      return was !== null;
    },
    runningId: () => running?.id ?? null,
  };
}
