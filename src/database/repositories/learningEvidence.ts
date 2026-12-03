import { ASSESSMENT_EVIDENCE, parseAssessment } from '@/features/practice/assessment';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase, SqlValue } from '../types';

/**
 * Evidence capture from existing activity. One small function per source,
 * called from the repository write that creates the activity, inside the same
 * transaction. None of these open a transaction of their own.
 *
 * Mapping to concepts: an item counts for a concept when it uses the
 * concept's topic (topic_id), or when its free-text topic matches the
 * concept's name or its topic's name (case-insensitive) and the courses do
 * not conflict. Items that match no concept write nothing.
 */

const DAY_MS = 86_400_000;

/** SQL matching concepts `c` (with topic `ctp`) to ?topicId, ?name (lowercased) and ?courseId. */
const MATCH = `
  SELECT c.id FROM concepts c LEFT JOIN topics ctp ON ctp.id = c.topic_id
  WHERE (?1 IS NOT NULL AND c.topic_id = ?1)
     OR (?2 IS NOT NULL AND (LOWER(TRIM(c.name)) = ?2 OR LOWER(TRIM(ctp.name)) = ?2)
         AND (c.course_id IS NULL OR ?3 IS NULL OR c.course_id = ?3))`;

export async function conceptIdsFor(
  db: SqlDatabase,
  item: { topicId: ID | null; topicName: string | null; courseId: ID | null },
): Promise<ID[]> {
  const name = item.topicName?.trim().toLowerCase() || null;
  if (!item.topicId && !name) return [];
  const rows = await db.getAllAsync<{ id: string }>(MATCH, [item.topicId, name, item.courseId]);
  return [...new Set(rows.map((r) => r.id))];
}

/** Flashcard rating → outcome. "Hard" is a correct, effortful recall. */
export const RATING_OUTCOME: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0.8, 3: 1, 4: 1 };

/**
 * One review of a card → recall evidence for the card's concepts. The first
 * presentation of a new card (state 0) is exposure, not retrieval, and is
 * skipped. The delay is the time since the card's previous review.
 */
export async function recordFlashcardEvidence(
  db: SqlDatabase,
  review: { reviewId: ID; cardId: ID; grade: 1 | 2 | 3 | 4; previousState: number; lastReviewAt: number | null; reviewedAt: number },
): Promise<number> {
  if (review.previousState === 0) return 0;
  const card = await db.getFirstAsync<{ topic_id: string | null; topic: string | null; course_id: string | null }>(
    'SELECT f.topic_id, f.topic, d.course_id FROM flashcards f JOIN flashcard_decks d ON d.id = f.deck_id WHERE f.id = ?',
    [review.cardId],
  );
  if (!card) return 0;
  const concepts = await conceptIdsFor(db, { topicId: card.topic_id, topicName: card.topic, courseId: card.course_id });
  const delay = review.lastReviewAt == null ? null : Math.max(0, (review.reviewedAt - review.lastReviewAt) / DAY_MS);
  for (const conceptId of concepts) {
    await db.runAsync(
      `INSERT OR IGNORE INTO learning_evidence (id, concept_id, source_kind, source_id, occurred_at, outcome, independent, hints_used, kind, difficulty, confidence, delay_days, notes, created_at)
       VALUES (?, ?, 'flashcard_review', ?, ?, ?, 1, 0, 'recall', NULL, NULL, ?, '', ?)`,
      [createId(review.reviewedAt), conceptId, review.reviewId, review.reviewedAt, RATING_OUTCOME[review.grade], delay, review.reviewedAt],
    );
  }
  return concepts.length;
}

/** Undoing a review removes the evidence it wrote. */
export async function removeFlashcardEvidence(db: SqlDatabase, reviewId: ID): Promise<void> {
  await db.runAsync("DELETE FROM learning_evidence WHERE source_kind = 'flashcard_review' AND source_id = ?", [reviewId]);
}

/** Question type → what the answer shows. */
export const QUESTION_KIND: Record<string, 'recall' | 'explanation' | 'procedure'> = {
  multiple_choice: 'recall',
  true_false: 'recall',
  short_answer: 'explanation',
  math: 'procedure',
  code: 'procedure',
  handwritten: 'procedure',
};

/**
 * What a graded question is evidence of: its assessment type when set
 * (explain → explanation, choose a method → strategy, unfamiliar problem →
 * transfer, ...), otherwise a default by answer format.
 */
export function evidenceKindFor(type: string, assessment: string | null | undefined) {
  const a = parseAssessment(assessment);
  return a ? ASSESSMENT_EVIDENCE[a] : (QUESTION_KIND[type] ?? 'procedure');
}

const EXAM_DIFFICULTY: Record<string, number> = { easy: 0.3, medium: 0.5, hard: 0.8 };

/**
 * Graded answers of a submitted attempt → evidence for each question's
 * concepts. Replaces what the attempt wrote before, so re-grading (AI or by
 * hand) updates the evidence; answers still waiting for a grade write none.
 * Outcome is points earned over points possible (partial credit counts).
 */
export async function recordExamEvidence(db: SqlDatabase, attemptId: ID): Promise<number> {
  const rows = await db.getAllAsync<{
    answer_id: string;
    points_awarded: number | null;
    points: number;
    type: string;
    assessment: string | null;
    topic_id: string | null;
    topic: string | null;
    course_id: string | null;
    difficulty: string | null;
    submitted_at: number | null;
  }>(
    `SELECT a.id AS answer_id, a.points_awarded, q.points, q.type, q.assessment, q.topic_id, q.topic, e.course_id, e.difficulty, t.submitted_at
     FROM attempt_answers a
     JOIN exam_attempts t ON t.id = a.attempt_id
     JOIN questions q ON q.id = a.question_id
     JOIN practice_exams e ON e.id = t.exam_id
     WHERE a.attempt_id = ?`,
    [attemptId],
  );
  let written = 0;
  for (const r of rows) {
    await db.runAsync("DELETE FROM learning_evidence WHERE source_kind = 'exam_answer' AND source_id = ?", [r.answer_id]);
    if (r.submitted_at == null || r.points_awarded == null || !(r.points > 0)) continue;
    const concepts = await conceptIdsFor(db, { topicId: r.topic_id, topicName: r.topic, courseId: r.course_id });
    const outcome = Math.min(1, Math.max(0, r.points_awarded / r.points));
    for (const conceptId of concepts) {
      const params: SqlValue[] = [
        createId(r.submitted_at),
        conceptId,
        r.answer_id,
        r.submitted_at,
        outcome,
        evidenceKindFor(r.type, r.assessment),
        r.difficulty ? (EXAM_DIFFICULTY[r.difficulty] ?? null) : null,
        r.submitted_at,
      ];
      await db.runAsync(
        `INSERT INTO learning_evidence (id, concept_id, source_kind, source_id, occurred_at, outcome, independent, hints_used, kind, difficulty, confidence, delay_days, notes, created_at)
         VALUES (?, ?, 'exam_answer', ?, ?, ?, 1, 0, ?, ?, NULL, NULL, '', ?)`,
        params,
      );
      written++;
    }
  }
  return written;
}
