/**
 * @jest-environment node
 */
import { backoffMs, jobsRepo } from '@/database/repositories/jobs';
import { createJobRunner, JobDeferred, JobFatal, type JobHandler } from '@/services/jobs/runner';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

let db: NodeSqlDatabase;
beforeEach(async () => {
  db = await createTestDb();
});

describe('jobsRepo', () => {
  it('dedupes active jobs by key and raises the priority of the waiting one', async () => {
    const a = await jobsRepo.enqueue(db, { kind: 'index', dedupeKey: 'doc:1', priority: 1, runAfter: 5_000 }, 1_000);
    const b = await jobsRepo.enqueue(db, { kind: 'index', dedupeKey: 'doc:1', priority: 5 }, 2_000);
    expect(b).toEqual({ id: a.id, deduped: true });
    const job = await jobsRepo.get(db, a.id);
    expect(job).toMatchObject({ priority: 5, runAfter: 2_000, status: 'queued' });
    expect((await jobsRepo.counts(db)).queued).toBe(1);

    // Once finished, the same key can be queued again.
    await jobsRepo.claimNext(db, 3_000);
    await jobsRepo.complete(db, a.id, 3_000);
    const c = await jobsRepo.enqueue(db, { kind: 'index', dedupeKey: 'doc:1' }, 4_000);
    expect(c.deduped).toBe(false);
    expect(c.id).not.toBe(a.id);
  });

  it('claims the most urgent due job first, oldest first among equals', async () => {
    const low = await jobsRepo.enqueue(db, { kind: 'k', priority: 0 }, 1_000);
    const high = await jobsRepo.enqueue(db, { kind: 'k', priority: 9 }, 2_000);
    const later = await jobsRepo.enqueue(db, { kind: 'k', priority: 99, runAfter: 10_000 }, 3_000);
    const low2 = await jobsRepo.enqueue(db, { kind: 'k', priority: 0 }, 4_000);

    expect((await jobsRepo.claimNext(db, 5_000))?.id).toBe(high.id);
    expect((await jobsRepo.claimNext(db, 5_000))?.id).toBe(low.id);
    expect((await jobsRepo.claimNext(db, 5_000))?.id).toBe(low2.id);
    expect(await jobsRepo.claimNext(db, 5_000)).toBeNull(); // `later` is not due yet
    const claimed = await jobsRepo.claimNext(db, 10_000);
    expect(claimed).toMatchObject({ id: later.id, status: 'running', attempts: 1 });
  });

  it('only claims kinds it was asked for', async () => {
    await jobsRepo.enqueue(db, { kind: 'embed', priority: 9 }, 1_000);
    const idx = await jobsRepo.enqueue(db, { kind: 'index' }, 1_000);
    expect((await jobsRepo.claimNext(db, 2_000, ['index']))?.id).toBe(idx.id);
  });

  it('retries with exponential backoff and fails after the last attempt', async () => {
    expect([1, 2, 3, 10].map((n) => backoffMs(n))).toEqual([30_000, 60_000, 120_000, 30 * 60_000]);
    const { id } = await jobsRepo.enqueue(db, { kind: 'k', maxAttempts: 2 }, 0);

    await jobsRepo.claimNext(db, 0);
    expect(await jobsRepo.fail(db, id, 'network down', 1_000)).toBe('queued');
    expect(await jobsRepo.get(db, id)).toMatchObject({ status: 'queued', runAfter: 31_000, lastError: 'network down', attempts: 1 });
    expect(await jobsRepo.claimNext(db, 30_000)).toBeNull();

    await jobsRepo.claimNext(db, 31_000);
    expect(await jobsRepo.fail(db, id, 'still down', 32_000)).toBe('failed');
    expect(await jobsRepo.get(db, id)).toMatchObject({ status: 'failed', attempts: 2, finishedAt: 32_000 });

    // A failed job can be retried by hand from scratch.
    expect(await jobsRepo.retry(db, id, 40_000)).toBe(true);
    expect(await jobsRepo.get(db, id)).toMatchObject({ status: 'queued', attempts: 0, lastError: null });
  });

  it('fails at once on a fatal error', async () => {
    const { id } = await jobsRepo.enqueue(db, { kind: 'k', maxAttempts: 5 }, 0);
    await jobsRepo.claimNext(db, 0);
    expect(await jobsRepo.fail(db, id, 'bad input', 1, { fatal: true })).toBe('failed');
  });

  it('defers without using up an attempt', async () => {
    const { id } = await jobsRepo.enqueue(db, { kind: 'k', maxAttempts: 1 }, 0);
    await jobsRepo.claimNext(db, 0);
    await jobsRepo.defer(db, id, 60_000, 'No AI server yet', 10);
    expect(await jobsRepo.get(db, id)).toMatchObject({ status: 'queued', attempts: 0, runAfter: 60_000, lastError: 'No AI server yet' });
    expect(await jobsRepo.nextDueAt(db)).toBe(60_000);
  });

  it('cancels queued jobs, ignores finished ones and frees the dedupe key', async () => {
    const { id } = await jobsRepo.enqueue(db, { kind: 'k', dedupeKey: 'x' }, 0);
    expect(await jobsRepo.cancel(db, id, 1)).toBe('queued');
    expect(await jobsRepo.cancel(db, id, 2)).toBeNull();
    expect(await jobsRepo.claimNext(db, 3)).toBeNull();
    expect((await jobsRepo.enqueue(db, { kind: 'k', dedupeKey: 'x' }, 4)).deduped).toBe(false);
    // Retrying the cancelled one now would duplicate the active job, so it is refused.
    expect(await jobsRepo.retry(db, id, 5)).toBe(false);
    expect(await jobsRepo.cancelByKey(db, 'x', 6)).toMatchObject({ was: 'queued' });
  });

  it('puts jobs that were running at shutdown back in the queue', async () => {
    const { id } = await jobsRepo.enqueue(db, { kind: 'k' }, 0);
    await jobsRepo.claimNext(db, 0);
    expect(await jobsRepo.recoverInterrupted(db, 100)).toBe(1);
    expect(await jobsRepo.get(db, id)).toMatchObject({ status: 'queued', runAfter: 100 });
  });

  it('clamps progress and only records it for running jobs', async () => {
    const { id } = await jobsRepo.enqueue(db, { kind: 'k' }, 0);
    await jobsRepo.setProgress(db, id, 0.5, 'half', 1);
    expect((await jobsRepo.get(db, id))?.progress).toBe(0);
    await jobsRepo.claimNext(db, 2);
    await jobsRepo.setProgress(db, id, 7, 'done soon', 3);
    expect(await jobsRepo.get(db, id)).toMatchObject({ progress: 1, progressLabel: 'done soon' });
  });

  it('prunes old finished jobs but keeps active and failed ones', async () => {
    const done = await jobsRepo.enqueue(db, { kind: 'k' }, 0);
    await jobsRepo.claimNext(db, 0);
    await jobsRepo.complete(db, done.id, 10);
    const failed = await jobsRepo.enqueue(db, { kind: 'k', maxAttempts: 1 }, 0);
    await jobsRepo.claimNext(db, 20);
    await jobsRepo.fail(db, failed.id, 'x', 20);
    await jobsRepo.enqueue(db, { kind: 'k' }, 30);
    expect(await jobsRepo.prune(db, 1_000)).toBe(1);
    expect(await jobsRepo.counts(db)).toMatchObject({ done: 0, failed: 1, queued: 1 });
  });
});

describe('job runner', () => {
  function runner(handlers: Record<string, JobHandler>, clock = { t: 1_000 }) {
    return createJobRunner({ getDb: () => db, handlers, now: () => clock.t, setTimer: () => null, clearTimer: () => undefined });
  }

  it('completes a job and records progress', async () => {
    const seen: number[] = [];
    const r = runner({
      work: async ({ progress, job }) => {
        await progress(0.5, 'halfway');
        seen.push((await jobsRepo.get(db, job.id))!.progress);
      },
    });
    const { id } = await jobsRepo.enqueue(db, { kind: 'work' }, 0);
    expect(await r.runOnce()).toBe(true);
    expect(seen).toEqual([0.5]);
    expect(await jobsRepo.get(db, id)).toMatchObject({ status: 'done', progress: 1 });
    expect(await r.runOnce()).toBe(false);
  });

  it('turns errors into retry, fatal failure and deferral', async () => {
    const clock = { t: 1_000 };
    const r = runner(
      {
        flaky: async () => {
          throw new Error('timeout');
        },
        broken: async () => {
          throw new JobFatal('unsupported file');
        },
        waiting: async () => {
          throw new JobDeferred(5_000, 'AI server not connected');
        },
      },
      clock,
    );
    const flaky = await jobsRepo.enqueue(db, { kind: 'flaky', priority: 3 }, 0);
    const broken = await jobsRepo.enqueue(db, { kind: 'broken', priority: 2 }, 0);
    const waiting = await jobsRepo.enqueue(db, { kind: 'waiting', priority: 1 }, 0);
    await r.runOnce();
    await r.runOnce();
    await r.runOnce();
    expect(await jobsRepo.get(db, flaky.id)).toMatchObject({ status: 'queued', attempts: 1, lastError: 'timeout', runAfter: 31_000 });
    expect(await jobsRepo.get(db, broken.id)).toMatchObject({ status: 'failed', lastError: 'unsupported file' });
    expect(await jobsRepo.get(db, waiting.id)).toMatchObject({ status: 'queued', attempts: 0, runAfter: 6_000 });
  });

  it('cancelling a running job aborts its handler and it stays cancelled', async () => {
    let release: () => void = () => undefined;
    let aborted = false;
    const r = runner({
      slow: ({ signal }) =>
        new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => {
            aborted = true;
          });
          release = resolve;
        }),
    });
    const { id } = await jobsRepo.enqueue(db, { kind: 'slow' }, 0);
    const run = r.runOnce();
    await new Promise<void>((res) => setImmediate(() => res()));
    expect(r.runningId()).toBe(id);
    expect(await r.cancel(id)).toBe(true);
    expect(aborted).toBe(true);
    release(); // the handler finishes anyway
    await run;
    expect(await jobsRepo.get(db, id)).toMatchObject({ status: 'cancelled' });
    expect(r.runningId()).toBeNull();
  });

  it('recovers interrupted jobs on start and drains the queue', async () => {
    const ran: string[] = [];
    const { id } = await jobsRepo.enqueue(db, { kind: 'work', payload: { n: 1 } }, 0);
    await jobsRepo.claimNext(db, 0); // the app closed while this was running
    await jobsRepo.enqueue(db, { kind: 'work', payload: { n: 2 } }, 1);
    const changes = jest.fn();
    const r = createJobRunner({
      getDb: () => db,
      handlers: {
        work: async ({ job }) => {
          ran.push(String(job.payload.n));
        },
      },
      now: () => 1_000,
      setTimer: () => null,
      clearTimer: () => undefined,
      onChange: changes,
    });
    await r.start();
    for (let i = 0; i < 20 && ran.length < 2; i++) await new Promise<void>((res) => setImmediate(() => res()));
    r.stop();
    expect(ran).toEqual(['1', '2']);
    expect((await jobsRepo.get(db, id))?.status).toBe('done');
    expect(changes).toHaveBeenCalled();
  });
});
