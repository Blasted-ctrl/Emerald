import { EXAM_SOON_DAYS, pickConcept, sentence, type NextStepInput, type StepKind } from '@/features/dashboard/nextStep';
import { nextChallenge } from '@/features/knowledge/model';
import type { LessonStep } from '@/features/lessons/sessionSteps';

/**
 * Smart sessions: a short, fixed-length plan built from what is due, so a
 * spare 5, 15, 30 or 60 minutes goes to the work that matters most.
 *
 * Blocks are filled in priority order, each given its ideal length or what is
 * left, and skipped when less than its minimum remains:
 *   mistakes due for reassessment (5 min each, at most 2)
 *   due flashcards (about 30 s a card, 3 to 20 min)
 *   covered notes due (1 min each, 2 to 10 min)
 *   the weakest concept's next challenge (10 min, at least 8)
 *   an unfinished lesson: its prediction, worked-example and conceptual
 *     question blocks (2 min a block, 5 to 15 min, at least 4)
 *   practice for an exam within two weeks (20 min, at least 10)
 * Sessions of 15 minutes or more keep 2 minutes at the end to note what to
 * revisit. Leftover time goes to the longest block, so the plan always adds up.
 */
export const SESSION_LENGTHS = [5, 15, 30, 60] as const;
export type SessionLength = (typeof SESSION_LENGTHS)[number];

export type BlockKind = StepKind | 'lesson' | 'reflect' | 'free';

/** Due work plus the lessons that could fill a block. */
export type SessionInput = NextStepInput & { lessons?: readonly LessonStep[] };

export type SessionBlock = {
  key: string;
  kind: BlockKind;
  title: string;
  detail: string;
  minutes: number;
  pathname?: string;
  params?: Record<string, string>;
};

export type SessionPlan = { minutes: number; blocks: SessionBlock[] };

type Candidate = Omit<SessionBlock, 'minutes'> & { ideal: number; min: number };

const DAY = 86_400_000;
const REFLECT_MINUTES = 2;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function candidates(input: SessionInput): Candidate[] {
  const out: Candidate[] = [];
  for (const m of input.dueMistakes.slice(0, 2)) {
    out.push({
      key: `mistake-${m.id}`,
      kind: 'mistake',
      title: 'Reassess a past mistake',
      detail: `${m.conceptName ? `${m.conceptName}: ` : ''}${sentence(m.problem, 70)} Solve it fresh, without looking at the correction.`,
      ideal: 5,
      min: 4,
      pathname: '/knowledge',
      params: { view: 'mistakes' },
    });
  }
  if (input.cardsDue > 0) {
    out.push({
      key: 'cards',
      kind: 'review',
      title: `Review flashcards`,
      detail: `${input.cardsDue} due. Answer before you flip.`,
      ideal: clamp(Math.ceil(input.cardsDue * 0.5), 3, 20),
      min: 3,
      pathname: '/flashcards/study',
    });
  }
  const recallDue = input.recall.reduce((s, r) => s + r.due, 0);
  if (recallDue > 0) {
    const first = input.recall[0]!;
    out.push({
      key: `recall-${first.notebookId}`,
      kind: 'recall',
      title: 'Recall covered notes',
      detail: `${recallDue} due, starting in ${first.title}. Say it before you reveal.`,
      ideal: clamp(recallDue, 2, 10),
      min: 2,
      pathname: `/notebook/${first.notebookId}`,
      params: { recall: '1', page: String(first.firstPageIndex) },
    });
  }
  const concept = pickConcept(input.concepts);
  if (concept) {
    const c = nextChallenge(concept, concept.prerequisites, input.now);
    out.push({
      key: `concept-${concept.id}`,
      kind: 'concept',
      title: c.type === 'prerequisite' ? `Strengthen a prerequisite of ${concept.name}` : concept.name,
      detail: c.text,
      ideal: 10,
      min: 8,
      pathname: '/knowledge',
      params: { concept: c.type === 'prerequisite' ? c.conceptId : concept.id, view: 'list' },
    });
  }
  const lesson = input.lessons?.[0];
  if (lesson) {
    out.push({
      key: `lesson-${lesson.id}`,
      kind: 'lesson',
      title: `${lesson.started ? 'Continue' : 'Start'} the lesson: ${lesson.title}`,
      detail: lessonDetail(lesson.remaining),
      ideal: clamp(lesson.remaining.length * 2, 5, 15),
      min: 4,
      pathname: `/lessons/${lesson.id}`,
    });
  }
  const exam = input.exams
    .filter((e) => e.startsAt > input.now && e.startsAt - input.now <= EXAM_SOON_DAYS * DAY)
    .sort((a, b) => a.startsAt - b.startsAt)[0];
  if (exam) {
    out.push({
      key: `exam-${exam.id}`,
      kind: 'exam',
      title: `Practice for ${exam.title}`,
      detail: `${exam.courseName}. Timed questions, then check what you missed.`,
      ideal: 20,
      min: 10,
      pathname: '/exams',
    });
  }
  return out;
}

/** What the lesson block asks for: its predictions, worked examples and conceptual questions. */
export function lessonDetail(remaining: readonly string[]): string {
  const n = (t: string) => remaining.filter((r) => r === t).length;
  const parts = [
    n('prediction') ? (n('prediction') === 1 ? 'a prediction' : `${n('prediction')} predictions`) : null,
    n('worked_example') ? (n('worked_example') === 1 ? 'a worked example' : `${n('worked_example')} worked examples`) : null,
    n('check') ? (n('check') === 1 ? 'a conceptual question' : `${n('check')} conceptual questions`) : null,
  ].filter((p): p is string => !!p);
  const left = `${remaining.length} block${remaining.length === 1 ? '' : 's'} left`;
  if (!parts.length) return `${left}.`;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${left}, including ${list}. Commit to each answer before you reveal.`;
}

/** `skip` holds block keys the student removed; the plan refills from the next candidates. */
export function planSession(minutes: number, input: SessionInput, skip: ReadonlySet<string> = new Set()): SessionPlan {
  const total = Math.max(1, Math.round(minutes));
  const reflect = total >= 15 ? REFLECT_MINUTES : 0;
  let left = total - reflect;
  const blocks: SessionBlock[] = [];

  for (const c of candidates(input)) {
    if (skip.has(c.key) || left < c.min) continue;
    const give = Math.min(c.ideal, left);
    const { ideal: _ideal, min: _min, ...block } = c;
    blocks.push({ ...block, minutes: give });
    left -= give;
    if (left <= 0) break;
  }

  if (!blocks.length) {
    blocks.push({
      key: 'free',
      kind: 'free',
      title: 'Free study',
      detail: 'Nothing is due. Pick one topic and work problems without notes; what you get wrong is the next thing to study.',
      minutes: left,
      pathname: '/exams',
    });
    left = 0;
  }

  if (left > 0) {
    // Leftover goes to the longest block (first one on ties) so the plan adds up.
    let longest = 0;
    blocks.forEach((b, i) => {
      if (b.minutes > blocks[longest]!.minutes) longest = i;
    });
    blocks[longest] = { ...blocks[longest]!, minutes: blocks[longest]!.minutes + left };
  }

  if (reflect) {
    blocks.push({
      key: 'reflect',
      kind: 'reflect',
      title: 'Note what to revisit',
      detail: 'One line: what was hardest, and what you will check next time.',
      minutes: reflect,
    });
  }
  return { minutes: total, blocks };
}

/** Short goal text for the focus timer and the study log. */
export function planGoal(plan: SessionPlan): string {
  const names = plan.blocks.filter((b) => b.kind !== 'reflect').map((b) => b.title.toLowerCase());
  return `Smart session: ${names.join(', ')}`.slice(0, 120);
}
