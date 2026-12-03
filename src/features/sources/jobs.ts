import { jobsRepo } from '@/database/repositories/jobs';
import { sourcesRepo } from '@/database/repositories/sources';
import type { SqlDatabase } from '@/database/types';
import type { Gate } from '@/features/ask/live';
import { JobDeferred, JobFatal, type JobHandler } from '@/services/jobs/runner';
import type { ID } from '@/types/models';

import { indexItem, pageInkSignature, pagesNeedingTranscript, planIndexing, type IndexTarget } from './indexer';
import { POLICY } from './policy';
import type { SourceKind } from './citations';

/**
 * Background work for sources, run by the job queue:
 * - index-source: extract PDF text if needed, then chunk and store an item.
 * - embed-source: compute vectors for new or changed chunks (opt-in).
 * - transcribe-page: AI reading of a handwritten page for search (opt-in).
 * Everything that sends material to the AI server checks the send gate
 * first and waits (without failing) while it is closed.
 */

export const JOB_KINDS = { index: 'index-source', embed: 'embed-source', transcribe: 'transcribe-page' } as const;

export type SourceJobDeps = {
  getDb: () => SqlDatabase;
  /** Native PDF text extraction; resolves with the document's text status. */
  extractDocumentText: (documentId: ID, onProgress: (done: number, total: number) => void) => Promise<string>;
  embed: (texts: string[], opts: { provider: string | null; signal: AbortSignal }) => Promise<{ vectors: number[][]; model: string; provider: string; inputTokens: number | null }>;
  transcribe: (pageId: ID, signal: AbortSignal) => Promise<{ text: string; confidence: string; model: string; inputTokens: number | null; outputTokens: number | null }>;
  /** Whether material may be sent for embeddings / page reading right now. */
  gate: (purpose: 'embeddings' | 'vision') => Gate;
  prefs: () => { semanticSearch: boolean; readHandwriting: boolean };
  recordUsage?: (feature: 'embeddings' | 'transcription', model: string, usage: { inputTokens: number | null; outputTokens: number | null }) => void;
  /** Called after sources changed (for UI refresh). */
  onSourcesChanged?: () => void;
  now?: () => number;
};

/** How long a closed gate postpones AI work before trying again. */
export const GATE_WAIT_MS = 15 * 60_000;
export const EMBED_BATCH = 64;

export const dedupeKeys = {
  index: (kind: SourceKind, refId: ID) => `index:${kind}:${refId}`,
  embed: (sourceId: ID) => `embed:${sourceId}`,
  transcribe: (pageId: ID) => `transcribe:${pageId}`,
};

/** Text sent for a chunk's vector: the heading gives a passage its context. */
export function embeddingText(c: { text: string; heading: string | null }): string {
  const text = c.heading && !c.text.startsWith(c.heading) ? `${c.heading}\n${c.text}` : c.text;
  return text.slice(0, 7_500);
}

export function createSourceHandlers(deps: SourceJobDeps): Record<string, JobHandler> {
  const now = deps.now ?? (() => Date.now());

  const index: JobHandler = async ({ job, signal, progress }) => {
    const kind = job.payload.kind;
    const refId = job.payload.refId;
    if ((kind !== 'document' && kind !== 'notebook') || typeof refId !== 'string') throw new JobFatal('Unknown item to index');
    const db = deps.getDb();
    if (kind === 'document' && job.payload.extract === true) {
      await progress(0, 'Reading PDF text');
      await deps.extractDocumentText(refId, (done, total) => {
        if (!signal.aborted) void progress((done / Math.max(1, total)) * 0.8, `Reading page ${done} of ${total}`);
      });
    }
    if (signal.aborted) return;
    await progress(0.9, 'Indexing');
    const target: IndexTarget = { kind, refId };
    const result = await indexItem(db, target, now());
    deps.onSourcesChanged?.();
    if (result.sourceId && result.chunks > 0 && deps.prefs().semanticSearch) {
      await jobsRepo.enqueue(db, { kind: JOB_KINDS.embed, dedupeKey: dedupeKeys.embed(result.sourceId), payload: { sourceId: result.sourceId }, priority: -1 }, now());
    }
  };

  const embed: JobHandler = async ({ job, signal, progress }) => {
    const sourceId = job.payload.sourceId;
    if (typeof sourceId !== 'string') throw new JobFatal('Unknown source');
    if (!deps.prefs().semanticSearch) return; // turned off since it was queued
    const gate = deps.gate('embeddings');
    if (!gate.ok) throw new JobDeferred(GATE_WAIT_MS, gate.reason);
    const db = deps.getDb();
    const source = await sourcesRepo.byId(db, sourceId);
    if (!source) return;
    // Stay with the model most vectors already use, so they remain comparable.
    const all = (await sourcesRepo.list(db)).map((s) => s.id);
    const pinned = await sourcesRepo.embeddingModelFor(db, all);
    let model = pinned?.model ?? null;
    const provider = pinned?.provider ?? null;
    const total = Math.max(1, source.chunkCount);
    let done = 0;
    // Bounded so a server that changes model mid-way cannot loop forever.
    for (let round = 0; round < Math.ceil(total / EMBED_BATCH) + 2; round++) {
      if (signal.aborted) return;
      const batch = await sourcesRepo.chunksNeedingEmbedding(db, sourceId, model, EMBED_BATCH);
      if (!batch.length) break;
      const result = await deps.embed(batch.map(embeddingText), { provider, signal });
      if (signal.aborted) return;
      model = result.model;
      await sourcesRepo.saveEmbeddings(
        db,
        batch.map((c, i) => ({ chunkId: c.id, chunkHash: c.hash, vector: result.vectors[i]! })),
        { model: result.model, provider: result.provider },
        now(),
      );
      deps.recordUsage?.('embeddings', result.model, { inputTokens: result.inputTokens, outputTokens: 0 });
      done += batch.length;
      await progress(Math.min(1, done / total), `${done} of ${total} passages`);
    }
    deps.onSourcesChanged?.();
  };

  const transcribe: JobHandler = async ({ job, signal, progress }) => {
    const pageId = job.payload.pageId;
    if (typeof pageId !== 'string') throw new JobFatal('Unknown page');
    if (!deps.prefs().readHandwriting) return;
    const gate = deps.gate('vision');
    if (!gate.ok) throw new JobDeferred(GATE_WAIT_MS, gate.reason);
    const db = deps.getDb();
    const page = await db.getFirstAsync<{ notebook_id: string }>('SELECT notebook_id FROM notebook_pages WHERE id = ?', [pageId]);
    if (!page) return;
    // The signature is taken before reading: ink added meanwhile makes it stale and it is read again later.
    const signature = await pageInkSignature(db, pageId);
    await progress(0.1, 'Reading handwriting');
    const result = await deps.transcribe(pageId, signal);
    if (signal.aborted) return;
    await sourcesRepo.saveTranscript(db, pageId, { text: result.text.trim(), signature, confidence: result.confidence, model: result.model }, now());
    deps.recordUsage?.('transcription', result.model, { inputTokens: result.inputTokens, outputTokens: result.outputTokens });
    await jobsRepo.enqueue(db, { kind: JOB_KINDS.index, dedupeKey: dedupeKeys.index('notebook', page.notebook_id), payload: { kind: 'notebook', refId: page.notebook_id } }, now());
  };

  return { [JOB_KINDS.index]: index, [JOB_KINDS.embed]: embed, [JOB_KINDS.transcribe]: transcribe };
}

export type SweepResult = { queued: number; removed: number };

const DAY = 24 * 60 * 60_000;

/**
 * Compares the library with the index and queues the work needed: changed
 * items are re-indexed, deleted ones lose their source, and (when turned on)
 * missing vectors and stale handwriting readings are queued. Also prunes old
 * cache packs, metrics and finished jobs. Cheap enough to run often.
 */
export async function sweepSources(
  db: SqlDatabase,
  prefs: { semanticSearch: boolean; readHandwriting: boolean },
  now = Date.now(),
): Promise<SweepResult> {
  let queued = 0;
  const plan = await planIndexing(db);
  for (const t of plan.toIndex) {
    const r = await jobsRepo.enqueue(
      db,
      {
        kind: JOB_KINDS.index,
        dedupeKey: dedupeKeys.index(t.kind, t.refId),
        payload: { kind: t.kind, refId: t.refId, extract: t.needsExtraction },
        // Typed notes are quick; PDF extraction can take a while.
        priority: t.needsExtraction ? 0 : 1,
      },
      now,
    );
    if (!r.deduped) queued++;
  }
  for (const id of plan.toRemove) await sourcesRepo.remove(db, id);

  if (prefs.semanticSearch) {
    for (const sourceId of await sourcesRepo.sourcesNeedingEmbedding(db)) {
      const r = await jobsRepo.enqueue(db, { kind: JOB_KINDS.embed, dedupeKey: dedupeKeys.embed(sourceId), payload: { sourceId }, priority: -1 }, now);
      if (!r.deduped) queued++;
    }
  }
  if (prefs.readHandwriting) {
    for (const p of await pagesNeedingTranscript(db, 10)) {
      const r = await jobsRepo.enqueue(
        db,
        { kind: JOB_KINDS.transcribe, dedupeKey: dedupeKeys.transcribe(p.pageId), payload: { pageId: p.pageId }, priority: -2, maxAttempts: 2 },
        now,
      );
      if (!r.deduped) queued++;
    }
  }

  await sourcesRepo.prunePacks(db, now - POLICY.packMaxAgeMs);
  await sourcesRepo.pruneLog(db, now - 30 * DAY);
  await jobsRepo.prune(db, now - 7 * DAY);
  await jobsRepo.prune(db, now - 30 * DAY, ['failed']);
  return { queued, removed: plan.toRemove.length };
}
