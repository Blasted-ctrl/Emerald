import { notebooksRepo } from '@/database/repositories/notebooks';
import { sourcesRepo } from '@/database/repositories/sources';
import type { Anchor } from '@/database/repositories/suggestions';
import type { SqlDatabase } from '@/database/types';
import { buildContextText, refHeader, type ContextGroup, type SourceRef } from '@/features/sources/citations';
import { indexItem, planIndexing } from '@/features/sources/indexer';
import { POLICY, type Strategy } from '@/features/sources/policy';
import { buildScopeContext, retrievePassages, type QueryVector } from '@/features/sources/retrieve';
import type { ID } from '@/types/models';

import type { AskAction } from './actions';

/**
 * Assembles the material for an Ask Emerald request. The scope's own
 * material comes first ([1], ...), then related passages from the same
 * folder and course. Every piece carries a numbered reference to a real
 * page, so the answer's citations can open it.
 */

export type AskScope =
  | { kind: 'selection'; notebookId: ID; pageId: ID; pageIndex: number; anchor: Anchor }
  | { kind: 'page'; notebookId: ID; pageId: ID; pageIndex: number }
  | { kind: 'notebook'; notebookId: ID; currentPageIndex?: number }
  | { kind: 'folder'; folderId: ID; title: string };

export type Renderers = {
  region: (pageId: ID, anchor: Anchor) => Promise<string>;
  page: (pageId: ID) => Promise<string>;
};

export type PreparedImage = { ref: SourceRef; dataUrl: string };

export type PreparedAsk = {
  refs: SourceRef[];
  /** Numbered text material (already wrapped as <material>), may be empty. */
  text: string;
  images: PreparedImage[];
  strategy: Strategy | 'images';
  query: string;
  /** "a selection on page 3 of Calculus", used in the instructions. */
  scopeLabel: string;
};

export class AskUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AskUnavailable';
  }
}

/** Notebook pages sent as images when a notebook has no searchable text. */
export const MAX_NOTEBOOK_IMAGES = 6;

type Args = {
  scope: AskScope;
  action: AskAction;
  question: string;
  renderers: Renderers;
  /** Embeds the query when semantic search is on and usable; null otherwise. */
  queryVector?: (sourceIds: readonly ID[], query: string) => Promise<QueryVector | null>;
  now?: number;
};

const unique = <T>(list: readonly T[]) => [...new Set(list)];

function renumber(groups: ContextGroup[], first: number): ContextGroup[] {
  return groups.map((g, i) => ({ ...g, ref: { ...g.ref, n: first + i } }));
}

/** Related passages from other material, skipping pages already sent. */
async function related(
  db: SqlDatabase,
  ids: readonly ID[],
  query: string,
  firstNumber: number,
  skip: (ref: SourceRef) => boolean,
  queryVector: QueryVector | null,
): Promise<ContextGroup[]> {
  if (!ids.length || !query.trim()) return [];
  const r = await retrievePassages(db, ids, query, {
    budgetTokens: POLICY.relatedBudgetTokens,
    maxChunks: POLICY.relatedMaxChunks,
    maxPerPage: 1,
    firstNumber,
    queryVector,
    overviewFallback: false,
  });
  return renumber(
    r.groups.filter((g) => !skip(g.ref)),
    firstNumber,
  );
}

async function contextIds(db: SqlDatabase, nb: { folderId: ID | null; courseId: ID | null }): Promise<ID[]> {
  const folder = nb.folderId ? await sourcesRepo.idsFor(db, { kind: 'folder', id: nb.folderId }) : [];
  const course = nb.courseId ? await sourcesRepo.idsFor(db, { kind: 'course', id: nb.courseId }) : [];
  return unique([...folder, ...course]);
}

export async function prepareAsk(db: SqlDatabase, args: Args): Promise<PreparedAsk> {
  const { scope, action } = args;
  const now = args.now ?? Date.now();
  const typed = args.question.trim();

  if (scope.kind === 'folder') {
    // Bring changed notes and already-extracted PDFs up to date first (PDF extraction stays in the background queue).
    const plan = await planIndexing(db);
    for (const t of plan.toIndex.filter((x) => !x.needsExtraction).slice(0, 40)) await indexItem(db, t, now);
    const ids = await sourcesRepo.idsFor(db, { kind: 'folder', id: scope.folderId });
    const query = typed || action.defaultQuery;
    const vector = (await args.queryVector?.(ids, query)) ?? null;
    const ctx = await buildScopeContext(db, { scopeKey: `folder:${scope.folderId}`, sourceIds: ids, query, queryVector: vector, now });
    if (!ctx.refs.length) {
      throw new AskUnavailable(
        'Nothing in this folder has text Emerald can search yet. PDFs are indexed in the background; handwritten pages need "Read handwriting for search" in Settings.',
      );
    }
    return { refs: ctx.refs, text: ctx.text, images: [], strategy: ctx.strategy, query, scopeLabel: `the folder "${scope.title}"` };
  }

  const nb = await notebooksRepo.get(db, scope.notebookId);
  if (!nb) throw new AskUnavailable('That notebook no longer exists.');
  // Typed notes are indexed on the spot so the answer sees what was just written.
  const indexed = await indexItem(db, { kind: 'notebook', refId: nb.id }, now);
  const ownId = indexed.sourceId;
  const others = (await contextIds(db, nb)).filter((id) => id !== ownId);
  const withOwn = ownId ? [ownId, ...others] : others;

  if (scope.kind === 'notebook') {
    const query = typed || action.defaultQuery;
    const vector = (await args.queryVector?.(withOwn, query)) ?? null;
    const ctx = ownId
      ? await buildScopeContext(db, { scopeKey: `notebook:${nb.id}`, sourceIds: [ownId], query, queryVector: vector, now })
      : null;
    if (ctx && ctx.refs.length) {
      const rel = await related(db, others, query, ctx.refs.length + 1, () => false, vector);
      const relText = buildContextText(rel);
      return {
        refs: [...ctx.refs, ...rel.map((g) => g.ref)],
        text: [ctx.text, relText].filter(Boolean).join('\n\n'),
        images: [],
        strategy: ctx.strategy,
        query,
        scopeLabel: `the notebook "${nb.title}"`,
      };
    }
    // Handwriting only: send page images (around the page being viewed).
    const pages = await notebooksRepo.listPages(db, nb.id);
    const start = Math.max(0, Math.min(pages.length - MAX_NOTEBOOK_IMAGES, (scope.currentPageIndex ?? 0) - 1));
    const chosen = pages.slice(start, start + MAX_NOTEBOOK_IMAGES);
    const images: PreparedImage[] = [];
    for (const [i, p] of chosen.entries()) {
      const ref: SourceRef = { n: i + 1, kind: 'notebook', refId: nb.id, title: nb.title, pageIndex: start + i, pageId: p.id, origin: 'page-image', reliability: 'own' };
      images.push({ ref, dataUrl: await args.renderers.page(p.id) });
    }
    const rel = await related(db, others, query, images.length + 1, () => false, vector);
    const more = pages.length > chosen.length ? ` (pages ${start + 1} to ${start + chosen.length} of ${pages.length})` : '';
    return {
      refs: [...images.map((im) => im.ref), ...rel.map((g) => g.ref)],
      text: buildContextText(rel),
      images,
      strategy: 'images',
      query,
      scopeLabel: `the notebook "${nb.title}"${more}`,
    };
  }

  // Selection or page: an image of what the student is looking at is [1].
  const pageText = ownId ? (await sourcesRepo.chunksOnPage(db, ownId, scope.pageIndex)).map((c) => c.text).join('\n') : '';
  const query = typed || [action.defaultQuery, pageText.slice(0, 400)].filter(Boolean).join(' ');
  const vector = (await args.queryVector?.(withOwn, query)) ?? null;
  const first: SourceRef = {
    n: 1,
    kind: 'notebook',
    refId: nb.id,
    title: nb.title,
    pageIndex: scope.pageIndex,
    pageId: scope.pageId,
    origin: scope.kind === 'selection' ? 'selection-image' : 'page-image',
    reliability: 'own',
  };
  const dataUrl = scope.kind === 'selection' ? await args.renderers.region(scope.pageId, scope.anchor) : await args.renderers.page(scope.pageId);
  const ownText: ContextGroup[] = scope.kind === 'page' && pageText ? [{ ref: { ...first, origin: 'typed-notes' }, passages: [{ heading: null, text: pageText }] }] : [];
  const samePage = (r: SourceRef) => r.kind === 'notebook' && r.refId === nb.id && r.pageIndex === scope.pageIndex;
  const rel = await related(db, withOwn, query, 2, samePage, vector);
  return {
    refs: [first, ...rel.map((g) => g.ref)],
    text: buildContextText([...ownText, ...rel]),
    images: [{ ref: first, dataUrl }],
    strategy: rel.length ? 'rag' : 'none',
    query,
    scopeLabel: scope.kind === 'selection' ? `a selected region on page ${scope.pageIndex + 1} of "${nb.title}"` : `page ${scope.pageIndex + 1} of "${nb.title}"`,
  };
}

/** Request content: numbered text material, then each image after its header, then the task. */
export function askContent(prepared: PreparedAsk, action: AskAction, question: string): ({ type: 'text'; text: string } | { type: 'image'; dataUrl: string })[] {
  const parts: ({ type: 'text'; text: string } | { type: 'image'; dataUrl: string })[] = [];
  if (prepared.text) parts.push({ type: 'text', text: prepared.text });
  for (const im of prepared.images) {
    parts.push({ type: 'text', text: refHeader(im.ref) });
    parts.push({ type: 'image', dataUrl: im.dataUrl });
  }
  const q = question.trim();
  parts.push({ type: 'text', text: q ? `${action.label}: ${q}` : `${action.label}.` });
  return parts;
}
