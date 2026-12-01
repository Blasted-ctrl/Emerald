import type { Flashcard } from '@/database/repositories/flashcards';
import type { ID } from '@/types/models';

import { CardState, isLearning, LEARN_AHEAD_MS, type Grade } from './srs';

/**
 * Pure study-session queue. The session keeps two lists:
 *
 * - `ready`: cards to show in order.
 * - `waiting`: learning cards rated in this session (or due shortly) that come
 *   back at their due time, sorted by due time.
 *
 * A waiting card that has become due is shown before the next ready card.
 * When nothing is ready, the earliest waiting card is shown early instead of
 * making the student wait (it is never more than LEARN_AHEAD_MS away).
 */
export type SessionQueue = { ready: Flashcard[]; waiting: Flashcard[] };

const byDue = (a: Flashcard, b: Flashcard) => a.dueAt - b.dueAt;

/**
 * Orders the initial queue: due learning cards first, then reviews with new
 * cards spread evenly among them so a session never ends on a block of new
 * material.
 */
export function createQueue(cards: Flashcard[], upcoming: Flashcard[] = []): SessionQueue {
  const learning = cards.filter((c) => isLearning(c.state));
  const reviews = cards.filter((c) => c.state === CardState.Review);
  const fresh = cards.filter((c) => c.state === CardState.New);
  const mixed: Flashcard[] = [];
  if (!reviews.length) mixed.push(...fresh);
  else if (!fresh.length) mixed.push(...reviews);
  else {
    // Insert new card i after review number round((i + 1) * gap).
    const gap = reviews.length / (fresh.length + 1);
    let r = 0;
    fresh.forEach((card, i) => {
      const until = Math.round((i + 1) * gap);
      while (r < until) mixed.push(reviews[r++]!);
      mixed.push(card);
    });
    while (r < reviews.length) mixed.push(reviews[r++]!);
  }
  const ids = new Set(cards.map((c) => c.id));
  return { ready: [...learning, ...mixed], waiting: upcoming.filter((c) => !ids.has(c.id)).sort(byDue) };
}

/**
 * Takes the next card to show at `now`. Returns null when the session is
 * finished. `early` is true when a learning card is shown before its due time.
 */
export function takeNext(q: SessionQueue, now: number): { card: Flashcard; early: boolean; queue: SessionQueue } | null {
  const first = q.waiting[0];
  if (first && first.dueAt <= now) {
    return { card: first, early: false, queue: { ready: q.ready, waiting: q.waiting.slice(1) } };
  }
  const next = q.ready[0];
  if (next) return { card: next, early: false, queue: { ready: q.ready.slice(1), waiting: q.waiting } };
  if (first) return { card: first, early: true, queue: { ready: q.ready, waiting: q.waiting.slice(1) } };
  return null;
}

/** Puts a just-rated card back when it is due again within the learn-ahead window. */
export function requeue(q: SessionQueue, rated: Flashcard, now: number): SessionQueue {
  const waiting = q.waiting.filter((c) => c.id !== rated.id);
  if (rated.suspended || rated.dueAt - now > LEARN_AHEAD_MS) return { ready: q.ready, waiting };
  return { ready: q.ready, waiting: [...waiting, rated].sort(byDue) };
}

/**
 * Reverses the last rating: `restored` (the card as it was before the rating)
 * becomes current again, the rated copy leaves the waiting list and the card
 * that was showing goes back to the front of the queue.
 */
export function undoInQueue(q: SessionQueue, restored: Flashcard, showing: Flashcard | null): SessionQueue {
  const drop = (c: Flashcard) => c.id !== restored.id && c.id !== showing?.id;
  return {
    ready: showing ? [showing, ...q.ready.filter(drop)] : q.ready.filter(drop),
    waiting: q.waiting.filter(drop),
  };
}

/** Remaining cards by kind, counting the card on screen. */
export function remaining(q: SessionQueue, current: Flashcard | null): { fresh: number; learning: number; review: number } {
  const out = { fresh: 0, learning: 0, review: 0 };
  const seen = new Set<ID>();
  for (const c of [...(current ? [current] : []), ...q.ready, ...q.waiting]) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    if (c.state === CardState.New) out.fresh++;
    else if (isLearning(c.state)) out.learning++;
    else out.review++;
  }
  return out;
}

export type SessionResult = { cardId: ID; grade: Grade; stateBefore: number; durationMs: number };

export type SessionSummary = {
  answers: number;
  cards: number;
  byGrade: Record<Grade, number>;
  /** Share of answers that were not "Again" (null with no answers). */
  recall: number | null;
  newCards: number;
  totalMs: number;
};

export function summarize(results: readonly SessionResult[]): SessionSummary {
  const byGrade: Record<Grade, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let totalMs = 0;
  for (const r of results) {
    byGrade[r.grade]++;
    totalMs += r.durationMs;
  }
  return {
    answers: results.length,
    cards: new Set(results.map((r) => r.cardId)).size,
    byGrade,
    recall: results.length ? (results.length - byGrade[1]) / results.length : null,
    newCards: new Set(results.filter((r) => r.stateBefore === CardState.New).map((r) => r.cardId)).size,
    totalMs,
  };
}

/** Time counted for one answer: long pauses (the tablet left on the desk) are capped. */
export const MAX_ANSWER_MS = 5 * 60_000;
