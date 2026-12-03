import { LEVEL_LABELS, levelRank, type Level } from '@/features/knowledge/model/types';

import type { DnaComponent, DnaContent } from '../validate/explore';

/**
 * Concept DNA diagnosis. The AI proposes the components of an idea; what to
 * review comes from the learner model's evidence, not from the AI:
 *
 * - No matching concept, or a concept without evidence: not assessed. This
 *   is never treated as weak; the component gets a quick check instead.
 * - Open mistakes on the concept, or p(known) under 0.5: review.
 * - Proficient or Mastered, or Applied with p(known) at least 0.7: solid,
 *   so it is skipped rather than taught again.
 * - Anything else: partly shown; a quick check decides.
 *
 * Components are listed in learning order (dependencies first).
 */

export type ConceptFacts = {
  id: string;
  name: string;
  level: Level;
  pKnown: number | null;
  evidenceCount: number;
  openMistakes: number;
};

export type DnaStatus = 'solid' | 'partial' | 'review' | 'unassessed';

export type DnaDiagnosis = {
  component: DnaComponent;
  /** The concept it was matched to, by the model's id or by exact name. */
  concept: ConceptFacts | null;
  status: DnaStatus;
  reason: string;
};

export const STATUS_LABELS: Record<DnaStatus, string> = {
  solid: 'Solid',
  partial: 'Partly shown',
  review: 'Review',
  unassessed: 'Not assessed',
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function matchConcept(component: DnaComponent, concepts: readonly ConceptFacts[]): ConceptFacts | null {
  if (component.conceptId) {
    const byId = concepts.find((c) => c.id === component.conceptId);
    if (byId) return byId;
  }
  const name = norm(component.name);
  return concepts.find((c) => norm(c.name) === name) ?? null;
}

export function diagnoseComponent(component: DnaComponent, concept: ConceptFacts | null): DnaDiagnosis {
  if (!concept) return { component, concept, status: 'unassessed', reason: 'Not in your knowledge graph yet, so there is no evidence either way.' };
  if (concept.evidenceCount === 0) return { component, concept, status: 'unassessed', reason: `${concept.name} has no evidence yet. Unassessed is not the same as weak.` };
  if (concept.openMistakes > 0) {
    return { component, concept, status: 'review', reason: `${concept.openMistakes} open mistake${concept.openMistakes === 1 ? '' : 's'} in your journal.` };
  }
  const rank = levelRank(concept.level);
  const p = concept.pKnown;
  if (rank >= levelRank('proficient') || (concept.level === 'applied' && p != null && p >= 0.7)) {
    return { component, concept, status: 'solid', reason: `${LEVEL_LABELS[concept.level]}${p != null ? `, p(known) ${Math.round(p * 100)}%` : ''}. Skipped.` };
  }
  if (p != null && p < 0.5) return { component, concept, status: 'review', reason: `p(known) ${Math.round(p * 100)}% from ${concept.evidenceCount} piece${concept.evidenceCount === 1 ? '' : 's'} of evidence.` };
  return { component, concept, status: 'partial', reason: `${LEVEL_LABELS[concept.level]} so far; a quick check will tell.` };
}

/** Dependencies first; ties keep the order the components were given in. */
export function learningOrder(components: readonly DnaComponent[]): DnaComponent[] {
  const byName = new Map(components.map((c) => [norm(c.name), c]));
  const out: DnaComponent[] = [];
  const state = new Map<DnaComponent, 'visiting' | 'done'>();
  const visit = (c: DnaComponent) => {
    const s = state.get(c);
    if (s === 'done' || s === 'visiting') return; // validated input has no loops; this guards anyway
    state.set(c, 'visiting');
    for (const d of c.dependsOn) {
      const dep = byName.get(norm(d));
      if (dep) visit(dep);
    }
    state.set(c, 'done');
    out.push(c);
  };
  components.forEach(visit);
  return out;
}

export type DnaPlan = {
  items: DnaDiagnosis[];
  review: DnaDiagnosis[];
  check: DnaDiagnosis[];
  skip: DnaDiagnosis[];
};

export function diagnoseDna(content: Pick<DnaContent, 'components'>, concepts: readonly ConceptFacts[]): DnaPlan {
  const items = learningOrder(content.components).map((c) => diagnoseComponent(c, matchConcept(c, concepts)));
  return {
    items,
    review: items.filter((d) => d.status === 'review'),
    check: items.filter((d) => d.status === 'unassessed' || d.status === 'partial'),
    skip: items.filter((d) => d.status === 'solid'),
  };
}
