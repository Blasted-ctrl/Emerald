import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { documentsRepo } from '@/database/repositories/documents';
import { jobsRepo } from '@/database/repositories/jobs';
import { featureGate } from '@/features/ask/live';
import { TRANSCRIBE_INSTRUCTIONS, TRANSCRIBE_SCHEMA } from '@/features/ask/actions';
import { createSourceHandlers, sweepSources } from '@/features/sources/jobs';
import { useSourcePrefs } from '@/features/sources/prefs';
import { embedTexts, requestJson } from '@/services/ai/client';
import { useAiConnection } from '@/services/ai/connection';
import { renderNotebookPage } from '@/services/ai/material';
import { indexDocumentText } from '@/services/documents';
import { useDataStore } from '@/stores/dataStore';

import { createJobRunner, type JobRunner } from './runner';

/**
 * The app's background queue: started at boot, it keeps the source index in
 * step with the library (a sweep at start, every few minutes, and shortly
 * after documents or notebooks change) and runs the opt-in AI work.
 */

const SWEEP_EVERY_MS = 5 * 60_000;
const SWEEP_AFTER_CHANGE_MS = 4_000;

let runner: JobRunner | null = null;
let sweepTimer: ReturnType<typeof setInterval> | null = null;
let changeTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
let sweeping = false;

function refresh() {
  useDataStore.getState().invalidate('jobs', 'sources');
}

function getRunner(): JobRunner {
  if (runner) return runner;
  const handlers = createSourceHandlers({
    getDb: db,
    extractDocumentText: async (documentId, onProgress) => {
      const doc = await documentsRepo.get(db(), documentId);
      if (!doc) return 'none';
      const status = await indexDocumentText(doc, onProgress);
      useDataStore.getState().invalidate('documents');
      return status;
    },
    embed: async (texts, opts) => {
      const r = await embedTexts(texts, { provider: opts.provider, signal: opts.signal });
      return { vectors: r.vectors, model: r.model, provider: r.provider, inputTokens: r.usage.inputTokens };
    },
    transcribe: async (pageId, signal) => {
      const image = await renderNotebookPage(pageId);
      const r = await requestJson<{ text: string; confidence: string }>({
        instructions: TRANSCRIBE_INSTRUCTIONS,
        messages: [{ role: 'user', content: [{ type: 'image', dataUrl: image }] }],
        schema: TRANSCRIBE_SCHEMA,
        model: 'fast',
        task: 'generation',
        signal,
      });
      return { text: r.data.text ?? '', confidence: r.data.confidence ?? 'low', model: r.model, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens };
    },
    gate: (purpose) => featureGate(useAiConnection.getState(), purpose),
    prefs: () => useSourcePrefs.getState(),
    recordUsage: (feature, model, usage) => {
      aiUsageRepo.record(db(), feature, model, usage).catch(() => undefined);
    },
    onSourcesChanged: refresh,
  });
  runner = createJobRunner({ getDb: db, handlers, onChange: refresh });
  return runner;
}

/** Queues index work for changed items and wakes the runner. */
export async function sweepNow(): Promise<void> {
  if (sweeping) return;
  sweeping = true;
  try {
    const prefs = useSourcePrefs.getState();
    const r = await sweepSources(db(), prefs);
    if (r.queued || r.removed) refresh();
    getRunner().kick();
  } finally {
    sweeping = false;
  }
}

/** Starts the queue (idempotent). Jobs interrupted by the app closing run again. */
export async function startBackgroundJobs(): Promise<void> {
  const r = getRunner();
  await r.start();
  sweepNow().catch(() => undefined);
  if (!sweepTimer) sweepTimer = setInterval(() => void sweepNow().catch(() => undefined), SWEEP_EVERY_MS);
  if (!unsubscribe) {
    unsubscribe = useDataStore.subscribe((state, prev) => {
      const v = state.versions;
      const p = prev.versions;
      if (v.documents === p.documents && v.notebooks === p.notebooks) return;
      if (changeTimer) clearTimeout(changeTimer);
      changeTimer = setTimeout(() => {
        changeTimer = null;
        void sweepNow().catch(() => undefined);
      }, SWEEP_AFTER_CHANGE_MS);
    });
  }
}

export function stopBackgroundJobs(): void {
  runner?.stop();
  if (sweepTimer) clearInterval(sweepTimer);
  sweepTimer = null;
  if (changeTimer) clearTimeout(changeTimer);
  changeTimer = null;
  unsubscribe?.();
  unsubscribe = null;
}

/** Cancels a job (aborting it when it is running). */
export async function cancelJob(id: string): Promise<boolean> {
  return getRunner().cancel(id);
}

/** Runs a failed or cancelled job again. */
export async function retryJob(id: string): Promise<boolean> {
  const ok = await jobsRepo.retry(db(), id);
  refresh();
  getRunner().kick();
  return ok;
}

/** Wakes the runner after work was queued elsewhere. */
export function kickJobs(): void {
  getRunner().kick();
}
