import { create } from 'zustand';

import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { sourcesRepo } from '@/database/repositories/sources';
import { suggestionsRepo, type Anchor } from '@/database/repositories/suggestions';
import { useSourcePrefs } from '@/features/sources/prefs';
import type { QueryVector } from '@/features/sources/retrieve';
import { AiError, embedTexts, isAbort, requestJson, streamChat } from '@/services/ai/client';
import { useAiConnection } from '@/services/ai/connection';
import { renderNotebookPage } from '@/services/ai/material';
import { mutate, useDataStore } from '@/stores/dataStore';
import { readableError } from '@/stores/overlayStore';
import type { ID } from '@/types/models';

import { askInstructions, LIVE_INSTRUCTIONS, LIVE_SCHEMA, liveBody, type AskAction, type LiveResult } from './actions';
import { featureGate, sendGate } from './live';
import { askContent, prepareAsk, type AskScope } from './prepare';
import { renderPageWithMark, renderRegion } from './render';

/**
 * Runs Ask Emerald requests. Answers stream into the suggestion layer (a
 * row in `suggestions`, never the student's ink). Several can run at once;
 * each can be stopped.
 */

type Streaming = { text: string; phase: 'preparing' | 'streaming' };

type AskState = {
  streaming: Record<string, Streaming>;
  set: (id: string, s: Streaming | null) => void;
};

export const useAskStore = create<AskState>((set) => ({
  streaming: {},
  set: (id, s) =>
    set((st) => {
      const next = { ...st.streaming };
      if (s) next[id] = s;
      else delete next[id];
      return { streaming: next };
    }),
}));

const controllers = new Map<string, AbortController>();

export function stopAsk(id: string): void {
  controllers.get(id)?.abort();
}

const refresh = () => useDataStore.getState().invalidate('suggestions');

/** A query vector for semantic search, when it is on and the stored vectors can be matched; never throws. */
async function queryVector(ids: readonly ID[], query: string, signal: AbortSignal): Promise<QueryVector | null> {
  if (!useSourcePrefs.getState().semanticSearch || !query.trim() || !ids.length) return null;
  if (!featureGate(useAiConnection.getState(), 'embeddings').ok) return null;
  try {
    const stored = await sourcesRepo.embeddingModelFor(db(), ids);
    if (!stored) return null;
    const r = await embedTexts([query.slice(0, 2_000)], { provider: stored.provider, signal });
    // A different model's vectors are not comparable: lexical search alone is used then.
    if (r.model !== stored.model || !r.vectors[0]) return null;
    aiUsageRepo.record(db(), 'embeddings', r.model, { inputTokens: r.usage.inputTokens, outputTokens: 0 }).catch(() => undefined);
    return { vector: r.vectors[0], model: r.model };
  } catch {
    return null;
  }
}

function anchorOf(scope: AskScope): Anchor | null {
  return scope.kind === 'selection' ? scope.anchor : null;
}

/**
 * Starts an Ask request. Resolves with the suggestion id once it exists (the
 * answer keeps streaming in the background); rejects when nothing may be sent.
 */
export async function startAsk(args: { scope: AskScope; action: AskAction; question: string }): Promise<ID> {
  const { scope, action, question } = args;
  const conn = useAiConnection.getState();
  const gate = scope.kind === 'folder' ? sendGate(conn) : featureGate(conn, 'vision');
  // Notebook scopes with typed text do not need vision, but most pages are handwriting: require it up front.
  if (!gate.ok) throw new Error(gate.reason);

  const id = await mutate(['suggestions'], () =>
    suggestionsRepo.create(db(), {
      origin: 'ask',
      scope: scope.kind,
      action: action.id,
      question: question.trim(),
      notebookId: scope.kind === 'folder' ? null : scope.notebookId,
      pageId: scope.kind === 'selection' || scope.kind === 'page' ? scope.pageId : null,
      pageIndex: scope.kind === 'selection' || scope.kind === 'page' ? scope.pageIndex : scope.kind === 'notebook' ? (scope.currentPageIndex ?? null) : null,
      folderId: scope.kind === 'folder' ? scope.folderId : null,
      anchor: anchorOf(scope),
    }),
  );
  void runAsk(id, args);
  return id;
}

async function runAsk(id: ID, args: { scope: AskScope; action: AskAction; question: string }): Promise<void> {
  const controller = new AbortController();
  controllers.set(id, controller);
  const store = useAskStore.getState();
  store.set(id, { text: '', phase: 'preparing' });
  let text = '';
  let lastFlush = 0;
  try {
    const prepared = await prepareAsk(db(), {
      scope: args.scope,
      action: args.action,
      question: args.question,
      renderers: { region: (pageId, anchor) => renderRegion(pageId, anchor), page: (pageId) => renderNotebookPage(pageId, { maxSide: 1400 }) },
      queryVector: (ids, q) => queryVector(ids, q, controller.signal),
    });
    if (controller.signal.aborted) throw new AiError('aborted', 'Stopped');
    await suggestionsRepo.setPrepared(db(), id, { refs: JSON.stringify(prepared.refs), strategy: prepared.strategy });
    refresh();
    store.set(id, { text: '', phase: 'streaming' });
    const result = await streamChat({
      instructions: askInstructions(args.action, prepared.scopeLabel),
      messages: [{ role: 'user', content: askContent(prepared, args.action, args.question) }],
      task: 'tutor',
      signal: controller.signal,
      onDelta: (delta) => {
        text += delta;
        const now = Date.now();
        if (now - lastFlush > 60) {
          lastFlush = now;
          useAskStore.getState().set(id, { text, phase: 'streaming' });
        }
      },
    });
    await suggestionsRepo.finish(db(), id, {
      body: result.text,
      status: 'complete',
      model: result.model,
      tokensIn: result.usage.inputTokens,
      tokensOut: result.usage.outputTokens,
    });
    aiUsageRepo.record(db(), 'ask', result.model, result.usage).catch(() => undefined);
  } catch (e) {
    if (isAbort(e) || controller.signal.aborted) {
      await suggestionsRepo.finish(db(), id, { body: text, status: 'stopped' }).catch(() => undefined);
    } else {
      await suggestionsRepo.finish(db(), id, { body: text, status: 'error', error: readableError(e) }).catch(() => undefined);
    }
  } finally {
    controllers.delete(id);
    useAskStore.getState().set(id, null);
    refresh();
  }
}

/**
 * One live check of a just-finished piece of handwriting. Creates a
 * suggestion only when the check found something; otherwise stays silent.
 */
export async function runLiveCheck(args: {
  notebookId: ID;
  pageId: ID;
  pageIndex: number;
  anchor: Anchor;
  signal: AbortSignal;
}): Promise<boolean> {
  const image = await renderPageWithMark(args.pageId, args.anchor);
  if (args.signal.aborted) return false;
  const r = await requestJson<LiveResult>({
    instructions: LIVE_INSTRUCTIONS,
    messages: [{ role: 'user', content: [{ type: 'image', dataUrl: image }, { type: 'text', text: 'Check the region marked as new.' }] }],
    schema: LIVE_SCHEMA,
    model: 'fast',
    task: 'grading',
    signal: args.signal,
  });
  aiUsageRepo.record(db(), 'live', r.model, r.usage).catch(() => undefined);
  if (args.signal.aborted) return false;
  const body = liveBody(r.data);
  if (!body) return false;
  const id = await suggestionsRepo.create(db(), {
    origin: 'live',
    scope: 'selection',
    action: 'live',
    notebookId: args.notebookId,
    pageId: args.pageId,
    pageIndex: args.pageIndex,
    anchor: args.anchor,
    body,
    status: 'complete',
    refs: JSON.stringify([
      { n: 1, kind: 'notebook', refId: args.notebookId, title: 'This page', pageIndex: args.pageIndex, pageId: args.pageId, origin: 'page-image', reliability: 'own' },
    ]),
  });
  await suggestionsRepo.finish(db(), id, { body, status: 'complete', model: r.model, tokensIn: r.usage.inputTokens, tokensOut: r.usage.outputTokens });
  refresh();
  return true;
}
