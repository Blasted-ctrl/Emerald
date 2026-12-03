import type { ContextGroup, Reliability, SourceKind, SourceRef } from './citations';
import { words } from './lexical';

/**
 * Hybrid retrieval, after candidates are found:
 * 1. fuse the lexical and semantic rankings with reciprocal rank fusion
 *    (scores from BM25 and cosine are not comparable, ranks are);
 * 2. rerank with features a reader would check: how many query terms the
 *    passage has, whether the exact phrase appears, how close the terms are,
 *    and whether a heading matches;
 * 3. select within a token budget, skipping near-duplicate (overlapping)
 *    passages and spreading picks over pages and sources;
 * 4. group by page and number the groups for citation.
 */

export type Candidate = {
  id: string;
  sourceId: string;
  kind: SourceKind;
  refId: string;
  title: string;
  pageIndex: number;
  pageId: string | null;
  heading: string | null;
  text: string;
  tokens: number;
  charStart: number;
  charEnd: number;
  origin: string;
  reliability: Reliability;
  /** Lexical relevance (BM25, higher is better), if it was a lexical hit. */
  lexical?: number;
  /** Cosine similarity to the query, if it was a semantic hit. */
  semantic?: number;
};

export type Ranked = Candidate & { score: number; fused: number };

export const RRF_K = 60;

/** Reciprocal rank fusion of the lexical and semantic orders. */
export function fuseRanks(candidates: readonly Candidate[], k = RRF_K): Map<string, number> {
  const fused = new Map<string, number>();
  const add = (list: Candidate[]) =>
    list.forEach((c, rank) => fused.set(c.id, (fused.get(c.id) ?? 0) + 1 / (k + rank + 1)));
  add(candidates.filter((c) => c.lexical !== undefined).sort((a, b) => b.lexical! - a.lexical!));
  add(candidates.filter((c) => c.semantic !== undefined).sort((a, b) => b.semantic! - a.semantic!));
  return fused;
}

const termMatches = (word: string, term: string) => (term.length >= 4 ? word.startsWith(term) : word === term);

/** Reranking features for one passage, each in [0, 1]. */
export function features(text: string, heading: string | null, terms: readonly string[], phrase: readonly string[]) {
  if (!terms.length) return { coverage: 0, phrase: 0, proximity: 0, heading: 0 };
  const toks = words(text);
  const positions = terms.map((t) => toks.flatMap((w, i) => (termMatches(w, t) ? [i] : [])));
  const found = positions.filter((p) => p.length > 0).length;
  const coverage = found / terms.length;

  const phraseAt = (i: number) => phrase.every((w, j) => toks[i + j] === w);
  let phraseScore = 0;
  if (phrase.length >= 2) {
    for (let i = 0; i + phrase.length <= toks.length; i++) {
      if (phraseAt(i)) {
        phraseScore = 1;
        break;
      }
    }
  }

  // Smallest window holding one occurrence of every found term.
  let proximity = 0;
  const present = positions.filter((p) => p.length > 0);
  if (present.length >= 2) {
    const events = present.flatMap((list, t) => list.map((pos) => ({ pos, t }))).sort((a, b) => a.pos - b.pos);
    const counts = new Map<number, number>();
    let have = 0;
    let best = Infinity;
    let left = 0;
    for (const e of events) {
      counts.set(e.t, (counts.get(e.t) ?? 0) + 1);
      if (counts.get(e.t) === 1) have++;
      while (have === present.length) {
        best = Math.min(best, e.pos - events[left]!.pos + 1);
        const l = events[left]!;
        counts.set(l.t, counts.get(l.t)! - 1);
        if (counts.get(l.t) === 0) have--;
        left++;
      }
    }
    proximity = Number.isFinite(best) ? Math.min(1, present.length / best) : 0;
  }

  const headingWords = heading ? words(heading) : [];
  const headingScore = headingWords.length && terms.some((t) => headingWords.some((w) => termMatches(w, t))) ? 1 : 0;
  return { coverage, phrase: phraseScore, proximity, heading: headingScore };
}

export const WEIGHTS = { fused: 0.55, coverage: 0.25, phrase: 0.1, proximity: 0.05, heading: 0.05 } as const;

/** Fuses and reranks; best first. `query` is the raw query (for the phrase feature). */
export function rerank(candidates: readonly Candidate[], terms: readonly string[], query: string): Ranked[] {
  const fused = fuseRanks(candidates);
  const max = Math.max(0, ...fused.values()) || 1;
  const phrase = words(query).filter((w) => terms.includes(w));
  return candidates
    .map((c) => {
      const f = features(c.text, c.heading, terms, phrase);
      const fusedNorm = (fused.get(c.id) ?? 0) / max;
      const score =
        WEIGHTS.fused * fusedNorm + WEIGHTS.coverage * f.coverage + WEIGHTS.phrase * f.phrase + WEIGHTS.proximity * f.proximity + WEIGHTS.heading * f.heading;
      return { ...c, fused: fusedNorm, score };
    })
    .sort((a, b) => b.score - a.score || a.pageIndex - b.pageIndex || a.charStart - b.charStart);
}

export type SelectOptions = { budgetTokens: number; maxChunks: number; maxPerPage: number };

function overlapRatio(a: Candidate, b: Candidate): number {
  if (a.sourceId !== b.sourceId || a.pageIndex !== b.pageIndex) return 0;
  const inter = Math.min(a.charEnd, b.charEnd) - Math.max(a.charStart, b.charStart);
  if (inter <= 0) return 0;
  return inter / Math.min(a.charEnd - a.charStart, b.charEnd - b.charStart || 1);
}

/**
 * Picks passages best first until the budget is spent. A passage mostly
 * covered by one already picked is skipped; each page gives at most
 * `maxPerPage`, and while other sources have candidates no single source
 * takes more than half the slots.
 */
export function selectPassages(ranked: readonly Ranked[], opts: SelectOptions): Ranked[] {
  const picked: Ranked[] = [];
  let tokens = 0;
  const sources = new Set(ranked.map((r) => r.sourceId));
  const perSourceCap = sources.size > 1 ? Math.max(1, Math.ceil(opts.maxChunks / 2)) : Infinity;
  const pass = (cap: number) => {
    for (const c of ranked) {
      if (picked.length >= opts.maxChunks) return;
      if (picked.includes(c)) continue;
      if (tokens + c.tokens > opts.budgetTokens && picked.length > 0) continue;
      if (picked.some((p) => overlapRatio(p, c) > 0.5)) continue;
      if (picked.filter((p) => p.sourceId === c.sourceId && p.pageIndex === c.pageIndex).length >= opts.maxPerPage) continue;
      if (picked.filter((p) => p.sourceId === c.sourceId).length >= cap) continue;
      picked.push(c);
      tokens += c.tokens;
    }
  };
  pass(perSourceCap);
  if (picked.length < opts.maxChunks) pass(Infinity);
  return picked;
}

/**
 * Groups picked passages by page, numbered from `firstNumber` in order of
 * relevance (the best page is cited first); passages within a page keep
 * their reading order.
 */
export function groupByPage(picked: readonly Candidate[], firstNumber = 1): ContextGroup[] {
  const groups: ContextGroup[] = [];
  const index = new Map<string, ContextGroup>();
  const order = new Map<string, Candidate[]>();
  for (const c of picked) {
    const key = `${c.sourceId}:${c.pageIndex}`;
    let g = index.get(key);
    if (!g) {
      const ref: SourceRef = {
        n: firstNumber + groups.length,
        kind: c.kind,
        refId: c.refId,
        title: c.title,
        pageIndex: c.pageIndex,
        pageId: c.pageId,
        origin: c.origin,
        reliability: c.reliability,
      };
      g = { ref, passages: [] };
      groups.push(g);
      index.set(key, g);
      order.set(key, []);
    }
    order.get(key)!.push(c);
  }
  for (const [key, list] of order) {
    const g = index.get(key)!;
    g.passages = [...list].sort((a, b) => a.charStart - b.charStart).map((c) => ({ heading: c.heading, text: c.text }));
    // A page mixing typed notes and an AI reading reports the less certain origin.
    if (list.some((c) => c.reliability === 'ai')) {
      g.ref.origin = 'ai-transcript';
      g.ref.reliability = 'ai';
    }
  }
  return groups;
}
