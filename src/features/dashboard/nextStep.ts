import { nextChallenge, WEAK_PREREQUISITE_P, type PrerequisiteInfo } from '@/features/knowledge/model';

/**
 * Picks what Home suggests next, from stored records only. Every suggestion
 * carries the reason it was chosen, so the student can see why and ignore it.
 *
 * Order, highest first:
 *   1. Mistakes whose reassessment date has passed (a fresh attempt is what
 *      resolves them, and the date was set so it is not an immediate repeat).
 *   2. Reviews that are due: flashcards and covered notes.
 *   3. An exam within EXAM_SOON_DAYS days.
 *   4. The weakest concept that has evidence and sits below the weak bar,
 *      with its next challenge (which may send to a weak prerequisite first).
 *   5. Otherwise the least developed concept that has been met in class
 *      but has no evidence yet.
 */
export const EXAM_SOON_DAYS = 14;
const DAY = 86_400_000;

export type StepKind = 'mistake' | 'review' | 'recall' | 'exam' | 'concept';

export type NextStep = {
  key: string;
  kind: StepKind;
  title: string;
  reason: string;
  /** Route and params to open. */
  pathname: string;
  params?: Record<string, string>;
};

export type StepConcept = PrerequisiteInfo & { exposure: number; prerequisites: PrerequisiteInfo[] };

export type NextStepInput = {
  now: number;
  cardsDue: number;
  recall: { notebookId: string; title: string; due: number; firstPageIndex: number }[];
  dueMistakes: { id: string; problem: string; conceptName: string | null }[];
  exams: { id: string; title: string; startsAt: number; courseName: string }[];
  concepts: StepConcept[];
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function daysUntil(now: number, at: number): number {
  return Math.max(0, Math.ceil((at - now) / DAY));
}

/** One sentence from free text: collapsed, clipped with an ellipsis, or closed with a full stop. */
export function sentence(s: string, n = 60): string {
  const t = s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.;:,\s]+$/, '');
  if (!t) return '';
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : `${t}.`;
}

export function planNextSteps(input: NextStepInput): NextStep[] {
  const steps: NextStep[] = [];

  if (input.dueMistakes.length) {
    const m = input.dueMistakes[0]!;
    steps.push({
      key: `mistake-${m.id}`,
      kind: 'mistake',
      title: input.dueMistakes.length === 1 ? 'Reassess a past mistake' : `Reassess ${plural(input.dueMistakes.length, 'past mistake')}`,
      reason: `${m.conceptName ? `${m.conceptName}: ` : ''}${sentence(m.problem) || 'A recorded mistake.'} Its reassessment date has passed, so a fresh attempt now counts.`,
      pathname: '/knowledge',
      params: { view: 'mistakes' },
    });
  }

  if (input.cardsDue > 0) {
    steps.push({
      key: 'cards',
      kind: 'review',
      title: `Review ${plural(input.cardsDue, 'flashcard')}`,
      reason: 'Due today on your review schedule. Reviewing on time keeps the intervals growing.',
      pathname: '/flashcards/study',
    });
  }

  const recallDue = input.recall.reduce((s, r) => s + r.due, 0);
  if (recallDue > 0) {
    const first = input.recall[0]!;
    steps.push({
      key: `recall-${first.notebookId}`,
      kind: 'recall',
      title: `Recall ${plural(recallDue, 'covered note')}`,
      reason: `${first.title}${input.recall.length > 1 ? ` and ${plural(input.recall.length - 1, 'other notebook')}` : ''}. Covers you hid for practice are due.`,
      pathname: `/notebook/${first.notebookId}`,
      params: { recall: '1', page: String(first.firstPageIndex) },
    });
  }

  const exam = input.exams
    .filter((e) => e.startsAt > input.now && e.startsAt - input.now <= EXAM_SOON_DAYS * DAY)
    .sort((a, b) => a.startsAt - b.startsAt)[0];
  if (exam) {
    const d = daysUntil(input.now, exam.startsAt);
    steps.push({
      key: `exam-${exam.id}`,
      kind: 'exam',
      title: `Practise for ${exam.title}`,
      reason: `${exam.courseName} exam ${d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}. A timed attempt shows what still needs work.`,
      pathname: '/exams',
    });
  }

  const concept = pickConcept(input.concepts);
  if (concept) {
    const c = nextChallenge(concept, concept.prerequisites, input.now);
    const assessed = concept.estimate.pKnown != null;
    steps.push({
      key: `concept-${concept.id}`,
      kind: 'concept',
      title: c.type === 'prerequisite' ? `Strengthen a prerequisite of ${concept.name}` : `Next on ${concept.name}`,
      reason: assessed
        ? `${c.text} Estimate ${Math.round(concept.estimate.pKnown! * 100)}% from ${plural(concept.estimate.evidenceCount, 'attempt')}.`
        : `${c.text} Met in ${plural(concept.exposure, 'topic')}, not checked yet.`,
      pathname: '/knowledge',
      params: { concept: c.type === 'prerequisite' ? c.conceptId : concept.id, view: 'list' },
    });
  }

  return steps;
}

/**
 * The weakest assessed concept below the weak bar; failing that, the most
 * exposed unassessed one. Ties break by name so the pick is stable.
 */
export function pickConcept(concepts: readonly StepConcept[]): StepConcept | null {
  const weak = concepts
    .filter((c) => c.estimate.pKnown != null && c.estimate.pKnown < WEAK_PREREQUISITE_P)
    .sort((a, b) => a.estimate.pKnown! - b.estimate.pKnown! || a.name.localeCompare(b.name));
  if (weak.length) return weak[0]!;
  const unassessed = concepts
    .filter((c) => c.estimate.pKnown == null && c.exposure > 0)
    .sort((a, b) => b.exposure - a.exposure || a.name.localeCompare(b.name));
  return unassessed[0] ?? null;
}
