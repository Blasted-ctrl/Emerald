import type { MistakeInput } from '@/database/repositories/knowledge';
import type { AttemptAnswer } from '@/database/repositories/practice';
import { describeKey, optionLetter, parseChoice, type Question } from '@/features/practice/model';
import type { ID } from '@/types/models';

import { DAY_MS, REASSESS_AFTER_DAYS } from './model';

/** The learner's response as readable text (handwriting is referred to, not transcribed). */
export function describeResponse(q: Question, response: string | null): string {
  if (response == null || !response.trim()) return 'No answer given.';
  switch (q.key.type) {
    case 'multiple_choice': {
      const key = q.key;
      const picked = parseChoice(response);
      return picked.length ? picked.map((i) => `${optionLetter(i)}. ${key.options[i] ?? ''}`).join('\n') : 'No answer given.';
    }
    case 'true_false':
      return response === 'true' ? 'True' : 'False';
    case 'handwritten':
      return 'Handwritten answer (see the exam results).';
    default:
      return response.trim();
  }
}

/**
 * A journal entry prefilled from a graded exam answer. The cause and error
 * type are left for the person: the grade shows that something went wrong,
 * not why.
 */
export function draftFromAnswer(input: {
  examTitle: string;
  courseId: ID | null;
  question: Question;
  answer: AttemptAnswer | undefined;
  questionIndex: number;
  submittedAt: number;
  conceptIds: ID[];
}): MistakeInput {
  const q = input.question;
  const reasoning = [
    q.key.type === 'handwritten' || q.key.type === 'code' ? '' : `Correct answer: ${describeKey(q.key)}`,
    q.explanation.trim(),
    input.answer?.feedback.trim() ? `Feedback: ${input.answer.feedback.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return {
    problem: q.prompt,
    attempt: describeResponse(q, input.answer?.response ?? null),
    incorrectStep: '',
    correctReasoning: reasoning,
    suspectedCause: '',
    errorType: 'unclassified',
    courseId: input.courseId,
    conceptIds: input.conceptIds,
    sources: [`${input.examTitle}, question ${input.questionIndex + 1}`],
    occurredAt: input.submittedAt,
    nextReviewAt: input.submittedAt + REASSESS_AFTER_DAYS * DAY_MS,
    sourceKind: 'exam_answer',
    sourceId: input.answer?.id ?? null,
  };
}
