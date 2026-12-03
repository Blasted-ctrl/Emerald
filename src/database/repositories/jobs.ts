import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * The persistent background job queue.
 *
 * - Priority: higher runs first; equal priority runs oldest first.
 * - Dedupe: at most one queued or running job per `dedupeKey`. Enqueueing a
 *   duplicate returns the existing job (raising its priority if the new one
 *   is more urgent, and making a waiting one run now).
 * - Retry: a failure is retried with exponential backoff until
 *   `maxAttempts`; then the job is failed and kept for the user to see.
 * - Defer: a job that cannot run yet (no AI server, for example) waits
 *   without using up an attempt.
 * - Cancel: queued and running jobs can be cancelled; the runner aborts a
 *   running one.
 * - Restarts: jobs that were running when the app closed are queued again.
 */

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export type Job = {
  id: ID;
  kind: string;
  dedupeKey: string | null;
  payload: Record<string, unknown>;
  priority: number;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  runAfter: number;
  progress: number;
  progressLabel: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
};

type Row = {
  id: string;
  kind: string;
  dedupe_key: string | null;
  payload: string;
  priority: number;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_after: number;
  progress: number;
  progress_label: string | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
};

function parsePayload(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const map = (r: Row): Job => ({
  id: r.id,
  kind: r.kind,
  dedupeKey: r.dedupe_key,
  payload: parsePayload(r.payload),
  priority: r.priority,
  status: r.status,
  attempts: r.attempts,
  maxAttempts: r.max_attempts,
  runAfter: r.run_after,
  progress: r.progress,
  progressLabel: r.progress_label,
  lastError: r.last_error,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  finishedAt: r.finished_at,
});

export type NewJob = {
  kind: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string | null;
  priority?: number;
  maxAttempts?: number;
  /** Earliest start (defaults to now). */
  runAfter?: number;
};

export const BACKOFF = { baseMs: 30_000, maxMs: 30 * 60_000 } as const;

/** Wait before retry number `attempt` (1-based): 30 s, 1 min, 2 min, ... capped at 30 min. */
export function backoffMs(attempt: number, base: number = BACKOFF.baseMs, max: number = BACKOFF.maxMs): number {
  return Math.min(max, base * 2 ** Math.max(0, attempt - 1));
}

const ACTIVE = `status IN ('queued', 'running')`;

export const jobsRepo = {
  async enqueue(db: SqlDatabase, job: NewJob, now = Date.now()): Promise<{ id: ID; deduped: boolean }> {
    const priority = job.priority ?? 0;
    const runAfter = job.runAfter ?? now;
    if (job.dedupeKey) {
      const existing = await db.getFirstAsync<Row>(`SELECT * FROM jobs WHERE dedupe_key = ? AND ${ACTIVE}`, [job.dedupeKey]);
      if (existing) {
        if (existing.status === 'queued' && (priority > existing.priority || runAfter < existing.run_after)) {
          await db.runAsync('UPDATE jobs SET priority = MAX(priority, ?), run_after = MIN(run_after, ?), updated_at = ? WHERE id = ?', [
            priority,
            runAfter,
            now,
            existing.id,
          ]);
        }
        return { id: existing.id, deduped: true };
      }
    }
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO jobs (id, kind, dedupe_key, payload, priority, status, attempts, max_attempts, run_after, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, ?)`,
      [id, job.kind, job.dedupeKey ?? null, JSON.stringify(job.payload ?? {}), priority, Math.max(1, job.maxAttempts ?? 3), runAfter, now, now],
    );
    return { id, deduped: false };
  },

  async get(db: SqlDatabase, id: ID): Promise<Job | null> {
    const r = await db.getFirstAsync<Row>('SELECT * FROM jobs WHERE id = ?', [id]);
    return r ? map(r) : null;
  },

  /** Marks the most urgent due job as running and returns it (counting the attempt). */
  async claimNext(db: SqlDatabase, now = Date.now(), kinds?: readonly string[]): Promise<Job | null> {
    const filter = kinds?.length ? `AND kind IN (${kinds.map(() => '?').join(', ')})` : '';
    const r = await db.getFirstAsync<Row>(
      `SELECT * FROM jobs WHERE status = 'queued' AND run_after <= ? ${filter} ORDER BY priority DESC, created_at, id LIMIT 1`,
      [now, ...(kinds ?? [])],
    );
    if (!r) return null;
    const changed = await db.runAsync(
      `UPDATE jobs SET status = 'running', attempts = attempts + 1, progress = 0, progress_label = NULL, updated_at = ?
       WHERE id = ? AND status = 'queued'`,
      [now, r.id],
    );
    if (!changed.changes) return null;
    return map({ ...r, status: 'running', attempts: r.attempts + 1, progress: 0, progress_label: null, updated_at: now });
  },

  async complete(db: SqlDatabase, id: ID, now = Date.now()): Promise<void> {
    await db.runAsync(
      `UPDATE jobs SET status = 'done', progress = 1, last_error = NULL, finished_at = ?, updated_at = ? WHERE id = ? AND status = 'running'`,
      [now, now, id],
    );
  },

  /**
   * Records a failure. Retries later with backoff while attempts remain
   * (unless `fatal`); otherwise the job is failed. Returns the new status.
   */
  async fail(db: SqlDatabase, id: ID, error: string, now = Date.now(), opts: { fatal?: boolean } = {}): Promise<JobStatus | null> {
    const r = await db.getFirstAsync<Row>('SELECT * FROM jobs WHERE id = ?', [id]);
    if (!r || r.status !== 'running') return r?.status ?? null;
    const message = error.slice(0, 500);
    if (!opts.fatal && r.attempts < r.max_attempts) {
      await db.runAsync(`UPDATE jobs SET status = 'queued', run_after = ?, last_error = ?, updated_at = ? WHERE id = ?`, [
        now + backoffMs(r.attempts),
        message,
        now,
        id,
      ]);
      return 'queued';
    }
    await db.runAsync(`UPDATE jobs SET status = 'failed', last_error = ?, finished_at = ?, updated_at = ? WHERE id = ?`, [message, now, now, id]);
    return 'failed';
  },

  /** Puts a running job back to wait until `until` without using up its attempt. */
  async defer(db: SqlDatabase, id: ID, until: number, reason: string, now = Date.now()): Promise<void> {
    await db.runAsync(
      `UPDATE jobs SET status = 'queued', attempts = MAX(0, attempts - 1), run_after = ?, last_error = ?, updated_at = ?
       WHERE id = ? AND status = 'running'`,
      [until, reason.slice(0, 500), now, id],
    );
  },

  /** Cancels a queued or running job. Returns its status before cancelling (null if it was not active). */
  async cancel(db: SqlDatabase, id: ID, now = Date.now()): Promise<JobStatus | null> {
    const r = await db.getFirstAsync<{ status: JobStatus }>('SELECT status FROM jobs WHERE id = ?', [id]);
    if (!r || (r.status !== 'queued' && r.status !== 'running')) return null;
    await db.runAsync(`UPDATE jobs SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ? AND ${ACTIVE}`, [now, now, id]);
    return r.status;
  },

  /** Cancels the active job with this dedupe key, if any; returns its id. */
  async cancelByKey(db: SqlDatabase, dedupeKey: string, now = Date.now()): Promise<{ id: ID; was: JobStatus } | null> {
    const r = await db.getFirstAsync<{ id: string; status: JobStatus }>(`SELECT id, status FROM jobs WHERE dedupe_key = ? AND ${ACTIVE}`, [dedupeKey]);
    if (!r) return null;
    await jobsRepo.cancel(db, r.id, now);
    return { id: r.id, was: r.status };
  },

  /** Runs a failed or cancelled job again from scratch. */
  async retry(db: SqlDatabase, id: ID, now = Date.now()): Promise<boolean> {
    const r = await db.getFirstAsync<Row>('SELECT * FROM jobs WHERE id = ?', [id]);
    if (!r || (r.status !== 'failed' && r.status !== 'cancelled')) return false;
    if (r.dedupe_key) {
      const active = await db.getFirstAsync(`SELECT 1 FROM jobs WHERE dedupe_key = ? AND ${ACTIVE}`, [r.dedupe_key]);
      if (active) return false;
    }
    await db.runAsync(
      `UPDATE jobs SET status = 'queued', attempts = 0, run_after = ?, progress = 0, progress_label = NULL, last_error = NULL,
         finished_at = NULL, updated_at = ? WHERE id = ?`,
      [now, now, id],
    );
    return true;
  },

  async setProgress(db: SqlDatabase, id: ID, fraction: number, label: string | null = null, now = Date.now()): Promise<void> {
    const p = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
    await db.runAsync(`UPDATE jobs SET progress = ?, progress_label = ?, updated_at = ? WHERE id = ? AND status = 'running'`, [p, label, now, id]);
  },

  async isActive(db: SqlDatabase, id: ID): Promise<boolean> {
    return !!(await db.getFirstAsync(`SELECT 1 FROM jobs WHERE id = ? AND ${ACTIVE}`, [id]));
  },

  /** After a restart nothing is running: put interrupted jobs back in the queue. */
  async recoverInterrupted(db: SqlDatabase, now = Date.now()): Promise<number> {
    return (await db.runAsync(`UPDATE jobs SET status = 'queued', run_after = ?, updated_at = ? WHERE status = 'running'`, [now, now])).changes;
  },

  /** When the next queued job becomes due (null when the queue is empty). */
  async nextDueAt(db: SqlDatabase): Promise<number | null> {
    const r = await db.getFirstAsync<{ t: number | null }>(`SELECT MIN(run_after) AS t FROM jobs WHERE status = 'queued'`);
    return r?.t ?? null;
  },

  async list(db: SqlDatabase, opts: { statuses?: readonly JobStatus[]; limit?: number } = {}): Promise<Job[]> {
    const statuses = opts.statuses ?? ['queued', 'running', 'failed'];
    const rows = await db.getAllAsync<Row>(
      `SELECT * FROM jobs WHERE status IN (${statuses.map(() => '?').join(', ')})
       ORDER BY CASE status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, priority DESC, created_at DESC LIMIT ?`,
      [...statuses, opts.limit ?? 50],
    );
    return rows.map(map);
  },

  async counts(db: SqlDatabase): Promise<Record<JobStatus, number>> {
    const rows = await db.getAllAsync<{ status: JobStatus; n: number }>('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status');
    const out: Record<JobStatus, number> = { queued: 0, running: 0, done: 0, failed: 0, cancelled: 0 };
    for (const r of rows) out[r.status] = r.n;
    return out;
  },

  /** Removes finished jobs older than `olderThan` (failed ones are kept a while longer by the caller's choice). */
  async prune(db: SqlDatabase, olderThan: number, statuses: readonly JobStatus[] = ['done', 'cancelled']): Promise<number> {
    return (
      await db.runAsync(`DELETE FROM jobs WHERE status IN (${statuses.map(() => '?').join(', ')}) AND updated_at < ?`, [...statuses, olderThan])
    ).changes;
  },

  async clearFailed(db: SqlDatabase): Promise<number> {
    return (await db.runAsync(`DELETE FROM jobs WHERE status = 'failed'`)).changes;
  },
};
