import type { Mistake } from '@/database/repositories/knowledge';

import { levelRank, type MistakeStatus } from './model';
import type { ConceptView } from './queries';

export type ConceptSort = 'name' | 'level' | 'p' | 'evidence' | 'recent';

/**
 * Ordering for the concept list. Concepts without evidence sort after those
 * with evidence for p(known) and recency, so "no evidence" never sorts as
 * the lowest score.
 */
export function sortConcepts(list: readonly ConceptView[], sort: ConceptSort): ConceptView[] {
  const byName = (a: ConceptView, b: ConceptView) => a.name.localeCompare(b.name);
  const nullsLast = (a: number | null, b: number | null) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : 0);
  return [...list].sort((a, b) => {
    switch (sort) {
      case 'name':
        return byName(a, b);
      case 'level':
        return levelRank(b.estimate.level) - levelRank(a.estimate.level) || byName(a, b);
      case 'p':
        return nullsLast(a.estimate.pKnown, b.estimate.pKnown) || (b.estimate.pKnown ?? 0) - (a.estimate.pKnown ?? 0) || byName(a, b);
      case 'evidence':
        return b.estimate.evidenceCount - a.estimate.evidenceCount || byName(a, b);
      case 'recent':
        return nullsLast(a.estimate.lastEvidenceAt, b.estimate.lastEvidenceAt) || (b.estimate.lastEvidenceAt ?? 0) - (a.estimate.lastEvidenceAt ?? 0) || byName(a, b);
    }
  });
}

export type ConceptGroup = { key: string; title: string; color: string | null; items: ConceptView[] };

/** Groups by course, keeping the given order within each group; unfiled concepts last. */
export function groupByCourse(list: readonly ConceptView[]): ConceptGroup[] {
  const groups = new Map<string, ConceptGroup>();
  for (const c of list) {
    const key = c.courseId ?? 'none';
    const g = groups.get(key) ?? { key, title: c.courseName ?? 'No course', color: c.courseColor, items: [] };
    g.items.push(c);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.title.localeCompare(b.title)));
}

export type MistakeFilter = 'open' | 'due' | MistakeStatus | 'all';

const isOpen = (m: Mistake) => m.status === 'suspected' || m.status === 'verified';

export function filterMistakes(list: readonly Mistake[], filter: MistakeFilter, now: number): Mistake[] {
  switch (filter) {
    case 'all':
      return [...list];
    case 'open':
      return list.filter(isOpen);
    case 'due':
      return list.filter((m) => isOpen(m) && m.nextReviewAt != null && m.nextReviewAt <= now);
    default:
      return list.filter((m) => m.status === filter);
  }
}
