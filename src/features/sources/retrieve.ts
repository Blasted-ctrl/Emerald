import { sourcesRepo, type LexicalMode } from '@/database/repositories/sources';
import type { SqlDatabase } from '@/database/types';
import type { ID } from '@/types/models';

import { buildContextText, parseRefs, type ContextGroup, type SourceRef } from './citations';
import { queryTerms } from './lexical';
import { chooseStrategy, packHash, packIsValid, POLICY, type Strategy } from './policy';
import { groupByPage, rerank, selectPassages, type Candidate } from './ranking';

/**
 * Retrieval and context assembly over indexed sources. Works fully offline
 * (lexical search); a query vector from the AI server adds semantic search
 * when available.
 */

export type QueryVector = { vector: readonly number[]; model: string };

export type RetrieveOptions = {
  budgetTokens: number;
  maxChunks: number;
  maxPerPage: number;
  /** Citation number of the first group. */
  firstNumber?: number;
  queryVector?: QueryVector | null;
  /** When nothing matches, use each source's opening passages instead of nothing (default true). */
  overviewFallback?: boolean;
};

export type Retrieved = {
  groups: ContextGroup[];
  candidates: number;
  lexicalMode: LexicalMode;
  semantic: boolean;
};

export async function retrievePassages(db: SqlDatabase, sourceIds: readonly ID[], query: string, opts: RetrieveOptions): Promise<Retrieved> {
  const terms = queryTerms(query);
  const lexical = await sourcesRepo.lexicalSearch(db, sourceIds, terms, 40);
  const semantic = opts.queryVector ? await sourcesRepo.semanticSearch(db, sourceIds, opts.queryVector.vector, opts.queryVector.model, 30) : [];
  const merged = new Map<string, Candidate>();
  for (const c of lexical.hits) merged.set(c.id, c);
  for (const c of semantic) {
    const prev = merged.get(c.id);
    merged.set(c.id, prev ? { ...prev, semantic: c.semantic } : c);
  }
  let candidates = [...merged.values()];
  // Nothing matched (or the request had no usable words): fall back to the opening passages.
  if (!candidates.length && opts.overviewFallback !== false) {
    candidates = (await sourcesRepo.leadingChunks(db, sourceIds, 2)).map((c, i) => ({ ...c, lexical: -i }));
  }
  const ranked = rerank(candidates, terms, query);
  const picked = selectPassages(ranked, { budgetTokens: opts.budgetTokens, maxChunks: opts.maxChunks, maxPerPage: opts.maxPerPage });
  return {
    groups: groupByPage(picked, opts.firstNumber ?? 1),
    candidates: candidates.length,
    lexicalMode: lexical.mode,
    semantic: semantic.length > 0,
  };
}

/** Every passage of the sources in reading order, one group per page, numbered from 1. */
export function wholeScopeGroups(chunks: readonly Candidate[]): ContextGroup[] {
  return groupByPage(chunks, 1);
}

export type ScopeContext = {
  text: string;
  refs: SourceRef[];
  strategy: Strategy;
  reason: string;
  cacheHit: boolean;
  tokens: number;
  lexicalMode: LexicalMode;
  semantic: boolean;
};

const tokensOf = (text: string) => Math.ceil(text.length / 4);

/**
 * Builds the material for one scope following the cache-versus-retrieval
 * policy, and logs the request's metrics. Numbering starts at 1, so the
 * scope's material must come first in a request.
 */
export async function buildScopeContext(
  db: SqlDatabase,
  args: { scopeKey: string; sourceIds: readonly ID[]; query: string; queryVector?: QueryVector | null; now?: number },
): Promise<ScopeContext> {
  const started = Date.now();
  const now = args.now ?? started;
  const size = await sourcesRepo.sizeOf(db, args.sourceIds);
  const decision = chooseStrategy(size, now);
  const mode = await sourcesRepo.lexicalMode(db);
  let result: ScopeContext;

  if (decision.strategy === 'none') {
    result = { text: '', refs: [], strategy: 'none', reason: decision.reason, cacheHit: false, tokens: 0, lexicalMode: mode, semantic: false };
  } else if (decision.strategy === 'rag') {
    const r = await retrievePassages(db, args.sourceIds, args.query, {
      budgetTokens: POLICY.ragBudgetTokens,
      maxChunks: POLICY.ragMaxChunks,
      maxPerPage: POLICY.ragMaxPerPage,
      queryVector: args.queryVector,
    });
    const text = buildContextText(r.groups);
    result = {
      text,
      refs: r.groups.map((g) => g.ref),
      strategy: 'rag',
      reason: decision.reason,
      cacheHit: false,
      tokens: tokensOf(text),
      lexicalMode: r.lexicalMode,
      semantic: r.semantic,
    };
  } else {
    const hash = packHash(size.sources);
    const pack = decision.strategy === 'cache' ? await sourcesRepo.getPack(db, args.scopeKey) : null;
    if (decision.strategy === 'cache' && pack && packIsValid(pack, hash)) {
      await sourcesRepo.touchPack(db, args.scopeKey, now);
      result = { text: pack.text, refs: parseRefs(pack.refs), strategy: 'cache', reason: decision.reason, cacheHit: true, tokens: pack.tokens, lexicalMode: mode, semantic: false };
    } else {
      const groups = wholeScopeGroups(await sourcesRepo.chunksOf(db, args.sourceIds));
      const text = buildContextText(groups);
      const refs = groups.map((g) => g.ref);
      if (decision.strategy === 'cache') {
        await sourcesRepo.putPack(db, args.scopeKey, { contentHash: hash, text, refs: JSON.stringify(refs), tokens: tokensOf(text) }, now);
      } else {
        // A changing scope's old pack is stale: drop it rather than keep it around.
        await sourcesRepo.dropPack(db, args.scopeKey);
      }
      result = { text, refs, strategy: decision.strategy, reason: decision.reason, cacheHit: false, tokens: tokensOf(text), lexicalMode: mode, semantic: false };
    }
  }

  await sourcesRepo
    .logRetrieval(
      db,
      {
        scope: args.scopeKey,
        strategy: result.strategy,
        cacheHit: result.cacheHit,
        lexicalMode: result.lexicalMode,
        semantic: result.semantic,
        candidates: size.chunkCount,
        chunksUsed: result.refs.length,
        contextTokens: result.tokens,
        elapsedMs: Date.now() - started,
      },
      now,
    )
    .catch(() => undefined);
  return result;
}

/** Retrieval of related material (course, folder) added after other material, numbered from `firstNumber`. */
export async function relatedContext(
  db: SqlDatabase,
  args: { sourceIds: readonly ID[]; query: string; firstNumber: number; queryVector?: QueryVector | null },
): Promise<{ text: string; refs: SourceRef[]; semantic: boolean }> {
  if (!args.sourceIds.length || !args.query.trim()) return { text: '', refs: [], semantic: false };
  const r = await retrievePassages(db, args.sourceIds, args.query, {
    budgetTokens: POLICY.relatedBudgetTokens,
    maxChunks: POLICY.relatedMaxChunks,
    maxPerPage: 1,
    firstNumber: args.firstNumber,
    queryVector: args.queryVector,
    // Unrelated opening passages would only be noise here.
    overviewFallback: false,
  });
  return { text: buildContextText(r.groups), refs: r.groups.map((g) => g.ref), semantic: r.semantic };
}
