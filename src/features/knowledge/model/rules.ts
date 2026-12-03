import { isIndependentSuccess } from './levels';
import { DAY_MS, SYMMETRIC_EDGES, type EdgeType, type Evidence, type MistakeStatus } from './types';

// ---- Connections ----------------------------------------------------------

/** Explanations that only assert similarity, which the graph should not hold. */
const VAGUE = /^(related|similar|same|connected|linked|see also|like|kind of the same|basically the same|they are related|they are similar)\b[.!]?$/i;

export const MIN_EXPLANATION_CHARS = 20;
export const MIN_EXPLANATION_WORDS = 4;

/**
 * A typed connection needs an explanation of how the two concepts relate.
 * Returns a problem to show, or null when it is acceptable.
 */
export function edgeProblem(input: { fromId: string; toId: string; type: EdgeType; explanation: string; confidence: number }): string | null {
  if (!input.fromId || !input.toId) return 'Choose both concepts';
  if (input.fromId === input.toId) return 'A concept cannot be connected to itself';
  const text = input.explanation.trim();
  if (!text) return 'Explain how the two concepts are connected';
  if (VAGUE.test(text)) return 'Say how they are connected, not only that they are related';
  const words = text.split(/\s+/).filter(Boolean).length;
  if (text.length < MIN_EXPLANATION_CHARS || words < MIN_EXPLANATION_WORDS) {
    return `Write a fuller explanation (at least ${MIN_EXPLANATION_WORDS} words)`;
  }
  if (text.length > 2000) return 'Keep the explanation under 2,000 characters';
  if (!(input.confidence >= 0 && input.confidence <= 1)) return 'Confidence must be between 0 and 100%';
  return null;
}

export const isSymmetric = (type: EdgeType) => SYMMETRIC_EDGES.includes(type);

/** Symmetric edges are stored with the smaller id first so A–B and B–A are the same row. */
export function normalizeEdge<T extends { fromId: string; toId: string; type: EdgeType }>(edge: T): T {
  if (isSymmetric(edge.type) && edge.toId < edge.fromId) return { ...edge, fromId: edge.toId, toId: edge.fromId };
  return edge;
}

/**
 * Would adding `from prerequisite_of to` create a cycle of prerequisites?
 * `edges` are existing accepted prerequisite edges.
 */
export function createsPrerequisiteCycle(edges: readonly { fromId: string; toId: string }[], fromId: string, toId: string): boolean {
  const next = new Map<string, string[]>();
  for (const e of edges) next.set(e.fromId, [...(next.get(e.fromId) ?? []), e.toId]);
  // A cycle exists if `from` is reachable from `to`.
  const seen = new Set<string>();
  const stack = [toId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === fromId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return false;
}

// ---- Mistake journal -------------------------------------------------------

/** Default delay before reassessing a mistake. */
export const REASSESS_AFTER_DAYS = 7;
/** A success sooner than this after the mistake does not resolve it. */
export const MIN_RESOLVE_DELAY_DAYS = 1;

export type MistakeForResolution = {
  occurredAt: number;
  createdAt: number;
  nextReviewAt: number | null;
  sourceKind: string | null;
  sourceId: string | null;
};

export type Resolution = { ok: true; evidence: Evidence } | { ok: false; reason: string };

/**
 * A mistake is resolved only by a later independent success on one of its
 * concepts, never by re-reading the solution:
 * - independent, no hints, outcome at least 0.8;
 * - at or after the scheduled reassessment, and at least a day after the
 *   mistake was logged (no immediate repeat from short-term memory);
 * - not a flashcard review (a memorised card is not a reassessment) and not
 *   the original answer itself.
 * The earliest qualifying evidence is returned.
 */
export function findResolvingEvidence(m: MistakeForResolution, evidence: readonly Evidence[]): Resolution {
  if (!evidence.length) {
    return {
      ok: false,
      reason: 'Nothing is recorded on the linked concepts yet. Resolving needs an independent, hint-free success on a new problem after the reassessment date.',
    };
  }
  const earliest = Math.max(m.nextReviewAt ?? 0, Math.max(m.occurredAt, m.createdAt) + MIN_RESOLVE_DELAY_DAYS * DAY_MS);
  const ok = evidence
    .filter(
      (e) =>
        isIndependentSuccess(e) &&
        e.occurredAt >= earliest &&
        e.sourceKind !== 'flashcard_review' &&
        !(m.sourceKind != null && e.sourceKind === m.sourceKind && e.sourceId === m.sourceId),
    )
    .sort((a, b) => a.occurredAt - b.occurredAt || (a.id < b.id ? -1 : 1));
  if (ok.length) return { ok: true, evidence: ok[0]! };
  return {
    ok: false,
    reason:
      'Resolving needs an independent, hint-free success on a new problem after the reassessment date. Re-reading the solution or repeating a flashcard does not count.',
  };
}

/** Status changes a person may make directly. Resolution goes through `findResolvingEvidence`. */
export function allowedTransitions(status: MistakeStatus): MistakeStatus[] {
  switch (status) {
    case 'suspected':
      return ['verified', 'rejected', 'resolved'];
    case 'verified':
      return ['suspected', 'rejected', 'resolved'];
    case 'rejected':
      return ['suspected'];
    case 'resolved':
      return ['verified'];
  }
}

export function mistakeProblem(input: { problem: string; conceptIds: readonly string[] }): string | null {
  if (!input.problem.trim()) return 'Describe the original problem';
  if (input.problem.length > 8000) return 'Keep the problem under 8,000 characters';
  return null;
}
