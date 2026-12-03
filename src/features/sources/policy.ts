import { hashParts } from './hash';

/**
 * Context caching versus retrieval (CAG versus RAG).
 *
 * - Small scopes are sent whole: a whole notebook of typed notes or a short
 *   handout fits easily, and the model sees everything instead of guessing
 *   which passages matter.
 *   - If the scope has also been stable for a while it is a cache candidate:
 *     the assembled pack is stored with a hash of its sources and reused
 *     byte for byte until a source changes. Identical prefixes are what
 *     provider-side prompt caching (OpenAI, Gemini) keys on, and reuse
 *     skips rebuilding the pack on the device.
 *   - A small scope that is still changing is sent whole but not stored: a
 *     pack that will be invalid within minutes is not worth keeping.
 * - Larger scopes use retrieval: the best passages within a token budget.
 *
 * Invalidation: a pack is valid only while the hash of its sources' content
 * hashes is unchanged, so editing, re-indexing, adding or removing any source
 * in the scope invalidates it.
 */

export type Strategy = 'cache' | 'full' | 'rag' | 'none';

export const POLICY = {
  /** Scopes up to this size are sent whole. */
  fullMaxTokens: 6_000,
  /** A scope unchanged for this long counts as stable. */
  stableAfterMs: 10 * 60_000,
  /** Retrieval budget and passage limits. */
  ragBudgetTokens: 3_200,
  ragMaxChunks: 12,
  ragMaxPerPage: 2,
  /** Retrieval budget for related course material added to a page or selection question. */
  relatedBudgetTokens: 1_600,
  relatedMaxChunks: 6,
  /** Packs not used for this long are pruned. */
  packMaxAgeMs: 14 * 24 * 60 * 60_000,
} as const;

export type ScopeSize = { totalTokens: number; sourceCount: number; lastChangedAt: number };

export function chooseStrategy(size: ScopeSize, now: number, policy = POLICY): { strategy: Strategy; reason: string } {
  if (size.sourceCount === 0 || size.totalTokens === 0) return { strategy: 'none', reason: 'Nothing in this scope is indexed yet' };
  if (size.totalTokens <= policy.fullMaxTokens) {
    return now - size.lastChangedAt >= policy.stableAfterMs
      ? { strategy: 'cache', reason: 'Small and unchanged: sent whole from the context cache' }
      : { strategy: 'full', reason: 'Small but recently edited: sent whole, not cached' };
  }
  return { strategy: 'rag', reason: 'Too large to send whole: the most relevant passages are retrieved' };
}

/** Identifies the sources (and their content) a pack was built from. */
export function packHash(sources: readonly { id: string; contentHash: string }[]): string {
  return hashParts([...sources].sort((a, b) => a.id.localeCompare(b.id)).map((s) => `${s.id}=${s.contentHash}`));
}

export function packIsValid(pack: { contentHash: string } | null | undefined, currentHash: string): boolean {
  return !!pack && pack.contentHash === currentHash;
}
