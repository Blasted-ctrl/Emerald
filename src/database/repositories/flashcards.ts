import {
  CardState,
  MASTERED_STABILITY_DAYS,
  NEW_CARDS_PER_DAY,
  newSrsState,
  type Grade,
  type ReviewOutcome,
  type SrsState,
} from '@/features/flashcards/srs';
import type { ID } from '@/types/models';
import { startOfDay } from '@/utils/date';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';
import { recordFlashcardEvidence, removeFlashcardEvidence } from './learningEvidence';

export type Deck = {
  id: ID;
  courseId: ID | null;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
  total: number;
  /** Learning and review cards due now. */
  due: number;
  /** Every new (never studied) card that is not suspended. */
  fresh: number;
  /** New cards that can still be introduced today (daily limit applied). */
  newToday: number;
  mastered: number;
};

export type CardSource = 'manual' | 'ai' | 'notebook' | 'document' | 'tutor';

export type Flashcard = SrsState & {
  id: ID;
  deckId: ID;
  front: string;
  back: string;
  frontImage: string | null;
  backImage: string | null;
  topic: string | null;
  sourceType: CardSource | null;
  sourceRef: string | null;
  suspended: boolean;
  createdAt: number;
  updatedAt: number;
};

export type CardInput = {
  front: string;
  back: string;
  frontImage?: string | null;
  backImage?: string | null;
  topic?: string | null;
  sourceType?: CardSource | null;
  sourceRef?: string | null;
};

export type ReviewRecord = {
  id: ID;
  cardId: ID;
  /** Front of the reviewed card, for history lists. */
  front: string;
  rating: Grade;
  /** Card state before the review. */
  state: number;
  reviewedAt: number;
  scheduledDays: number;
  durationMs: number | null;
};

/** What is ready to study now, the same numbers the study queue uses. */
export type DueCount = { learning: number; review: number; fresh: number; total: number };

type DeckRow = {
  id: string;
  course_id: string | null;
  name: string;
  description: string;
  created_at: number;
  updated_at: number;
  course_name: string | null;
  course_color: string | null;
  total: number;
  due: number;
  fresh: number;
  introduced: number;
  mastered: number;
};

type CardRow = {
  id: string;
  deck_id: string;
  front: string;
  back: string;
  front_image: string | null;
  back_image: string | null;
  topic: string | null;
  source_type: string | null;
  source_ref: string | null;
  suspended: number;
  state: number;
  due_at: number;
  stability: number;
  stability_fast: number;
  difficulty: number;
  scheduled_days: number;
  learning_step: number;
  schedule_status: string;
  reps: number;
  lapses: number;
  last_review_at: number | null;
  created_at: number;
  updated_at: number;
};

/** New cards a deck may still introduce today. */
export function newAllowance(fresh: number, introducedToday: number, perDay = NEW_CARDS_PER_DAY): number {
  return Math.min(fresh, Math.max(0, perDay - introducedToday));
}

const mapDeck = (r: DeckRow): Deck => ({
  id: r.id,
  courseId: r.course_id,
  name: r.name,
  description: r.description,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  courseName: r.course_name,
  courseColor: r.course_color,
  total: r.total,
  due: r.due,
  fresh: r.fresh,
  newToday: newAllowance(r.fresh, r.introduced),
  mastered: r.mastered,
});

const mapCard = (r: CardRow): Flashcard => ({
  id: r.id,
  deckId: r.deck_id,
  front: r.front,
  back: r.back,
  frontImage: r.front_image,
  backImage: r.back_image,
  topic: r.topic,
  sourceType: r.source_type as CardSource | null,
  sourceRef: r.source_ref,
  suspended: r.suspended === 1,
  state: r.state,
  dueAt: r.due_at,
  stability: r.stability,
  stabilityFast: r.stability_fast,
  difficulty: r.difficulty,
  scheduledDays: r.scheduled_days,
  learningStep: r.learning_step,
  scheduleStatus: r.schedule_status,
  reps: r.reps,
  lapses: r.lapses,
  lastReviewAt: r.last_review_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const SRS_COLUMNS =
  'state = ?, due_at = ?, stability = ?, stability_fast = ?, difficulty = ?, scheduled_days = ?, learning_step = ?, schedule_status = ?, reps = ?, lapses = ?, last_review_at = ?';

function srsParams(s: SrsState): (number | string | null)[] {
  return [s.state, s.dueAt, s.stability, s.stabilityFast, s.difficulty, s.scheduledDays, s.learningStep, s.scheduleStatus, s.reps, s.lapses, s.lastReviewAt];
}

/** New cards first studied today: reviews logged while the card was still new. */
const INTRODUCED_TODAY = `(SELECT COUNT(*) FROM flashcard_reviews r JOIN flashcards f ON f.id = r.card_id
  WHERE f.deck_id = d.id AND r.state = ${CardState.New} AND r.reviewed_at >= ?2)`;

/** Parameters ?1 = now, ?2 = start of today. */
function selectDecks(now: number) {
  return {
    sql: `SELECT d.*, c.name AS course_name, c.color AS course_color,
            (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id) AS total,
            (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.suspended = 0 AND f.state != ${CardState.New} AND f.due_at <= ?1) AS due,
            (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.suspended = 0 AND f.state = ${CardState.New} AND f.due_at <= ?1) AS fresh,
            ${INTRODUCED_TODAY} AS introduced,
            (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id AND f.state = ${CardState.Review} AND f.stability >= ${MASTERED_STABILITY_DAYS}) AS mastered
          FROM flashcard_decks d LEFT JOIN courses c ON c.id = d.course_id`,
    params: [now, startOfDay(now)],
  };
}

export function validateCard(input: CardInput): string | null {
  if (!input.front.trim() && !input.frontImage) return 'The front of the card is empty';
  if (!input.back.trim() && !input.backImage) return 'The back of the card is empty';
  if (input.front.length > 8000 || input.back.length > 8000) return 'Keep each side under 8,000 characters';
  return null;
}

const imagesOf = (rows: { front_image: string | null; back_image: string | null }[]): string[] =>
  rows.flatMap((r) => [r.front_image, r.back_image]).filter((u): u is string => !!u);

export const flashcardsRepo = {
  // ---- Decks ---------------------------------------------------------------
  async listDecks(db: SqlDatabase, opts: { courseId?: ID } = {}, now = Date.now()): Promise<Deck[]> {
    const q = selectDecks(now);
    const where = opts.courseId ? 'WHERE d.course_id = ?3' : '';
    const rows = await db.getAllAsync<DeckRow>(`${q.sql} ${where} ORDER BY d.updated_at DESC`, opts.courseId ? [...q.params, opts.courseId] : q.params);
    return rows.map(mapDeck);
  },

  async getDeck(db: SqlDatabase, id: ID, now = Date.now()): Promise<Deck | null> {
    const q = selectDecks(now);
    const row = await db.getFirstAsync<DeckRow>(`${q.sql} WHERE d.id = ?3`, [...q.params, id]);
    return row ? mapDeck(row) : null;
  },

  async createDeck(db: SqlDatabase, input: { name: string; description?: string; courseId: ID | null }, now = Date.now()): Promise<ID> {
    const name = input.name.trim();
    if (!name) throw new Error('Give the deck a name');
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO flashcard_decks (id, course_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, input.courseId, name.slice(0, 160), (input.description ?? '').trim(), now, now],
    );
    return id;
  },

  async updateDeck(db: SqlDatabase, id: ID, input: { name: string; description?: string; courseId: ID | null }, now = Date.now()): Promise<void> {
    const name = input.name.trim();
    if (!name) throw new Error('Give the deck a name');
    await db.runAsync('UPDATE flashcard_decks SET name = ?, description = ?, course_id = ?, updated_at = ? WHERE id = ?', [
      name.slice(0, 160),
      (input.description ?? '').trim(),
      input.courseId,
      now,
      id,
    ]);
  },

  /**
   * Deletes the deck; its cards and their review history cascade. Returns the
   * image files its cards used so the caller can delete them.
   */
  async removeDeck(db: SqlDatabase, id: ID): Promise<string[]> {
    const rows = await db.getAllAsync<{ front_image: string | null; back_image: string | null }>(
      'SELECT front_image, back_image FROM flashcards WHERE deck_id = ?',
      [id],
    );
    await db.runAsync('DELETE FROM flashcard_decks WHERE id = ?', [id]);
    return imagesOf(rows);
  },

  // ---- Cards ---------------------------------------------------------------
  async listCards(db: SqlDatabase, deckId: ID): Promise<Flashcard[]> {
    const rows = await db.getAllAsync<CardRow>('SELECT * FROM flashcards WHERE deck_id = ? ORDER BY created_at', [deckId]);
    return rows.map(mapCard);
  },

  async getCard(db: SqlDatabase, id: ID): Promise<Flashcard | null> {
    const row = await db.getFirstAsync<CardRow>('SELECT * FROM flashcards WHERE id = ?', [id]);
    return row ? mapCard(row) : null;
  },

  async createCards(db: SqlDatabase, deckId: ID, inputs: CardInput[], now = Date.now()): Promise<ID[]> {
    for (const input of inputs) {
      const error = validateCard(input);
      if (error) throw new Error(error);
    }
    const ids: ID[] = [];
    await db.transaction(async () => {
      for (const [i, input] of inputs.entries()) {
        // Offset creation times so cards keep their order.
        const at = now + i;
        const id = createId(at);
        const s = newSrsState(at);
        await db.runAsync(
          `INSERT INTO flashcards (id, deck_id, front, back, front_image, back_image, topic, source_type, source_ref,
             state, due_at, stability, stability_fast, difficulty, scheduled_days, learning_step, schedule_status, reps, lapses, last_review_at,
             created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            deckId,
            input.front.trim(),
            input.back.trim(),
            input.frontImage ?? null,
            input.backImage ?? null,
            input.topic?.trim() || null,
            input.sourceType ?? 'manual',
            input.sourceRef ?? null,
            ...srsParams(s),
            at,
            at,
          ],
        );
        ids.push(id);
      }
      await db.runAsync('UPDATE flashcard_decks SET updated_at = ? WHERE id = ?', [now, deckId]);
    });
    return ids;
  },

  /** Updates the content; `deckId` moves the card (its progress is kept). */
  async updateCard(db: SqlDatabase, id: ID, input: CardInput & { deckId?: ID }, now = Date.now()): Promise<void> {
    const error = validateCard(input);
    if (error) throw new Error(error);
    await db.runAsync(
      'UPDATE flashcards SET front = ?, back = ?, front_image = ?, back_image = ?, topic = ?, deck_id = COALESCE(?, deck_id), updated_at = ? WHERE id = ?',
      [input.front.trim(), input.back.trim(), input.frontImage ?? null, input.backImage ?? null, input.topic?.trim() || null, input.deckId ?? null, now, id],
    );
  },

  /** Deletes the card and its history. Returns the image files it used. */
  async removeCard(db: SqlDatabase, id: ID): Promise<string[]> {
    const rows = await db.getAllAsync<{ front_image: string | null; back_image: string | null }>(
      'SELECT front_image, back_image FROM flashcards WHERE id = ?',
      [id],
    );
    await db.runAsync('DELETE FROM flashcards WHERE id = ?', [id]);
    return imagesOf(rows);
  },

  async setSuspended(db: SqlDatabase, id: ID, suspended: boolean, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE flashcards SET suspended = ?, updated_at = ? WHERE id = ?', [suspended ? 1 : 0, now, id]);
  },

  /** Forgets the card's progress so it is studied as new again. Review history is kept. */
  async resetCard(db: SqlDatabase, id: ID, now = Date.now()): Promise<void> {
    await db.runAsync(`UPDATE flashcards SET ${SRS_COLUMNS}, updated_at = ? WHERE id = ?`, [...srsParams(newSrsState(now)), now, id]);
  },

  // ---- Studying -------------------------------------------------------------
  /** New cards already introduced today, per deck. */
  async introducedToday(db: SqlDatabase, deckId: ID | null, now = Date.now()): Promise<Map<ID, number>> {
    const rows = await db.getAllAsync<{ deck_id: string; n: number }>(
      `SELECT f.deck_id, COUNT(*) AS n FROM flashcard_reviews r JOIN flashcards f ON f.id = r.card_id
       WHERE r.state = ${CardState.New} AND r.reviewed_at >= ? ${deckId ? 'AND f.deck_id = ?' : ''}
       GROUP BY f.deck_id`,
      deckId ? [startOfDay(now), deckId] : [startOfDay(now)],
    );
    return new Map(rows.map((r) => [r.deck_id, r.n]));
  },

  /**
   * The cards to study now: due learning cards first, then due review cards
   * (most overdue first), then new cards in the order they were added, at
   * most `newLimit` per deck per day (plus `extraNew` beyond the limit).
   * `deckId` null studies every deck.
   */
  async studyQueue(
    db: SqlDatabase,
    deckId: ID | null,
    opts: { newLimit?: number; extraNew?: number; now?: number } = {},
  ): Promise<Flashcard[]> {
    const now = opts.now ?? Date.now();
    const newLimit = opts.newLimit ?? NEW_CARDS_PER_DAY;
    const extra = Math.max(0, opts.extraNew ?? 0);
    const deckFilter = deckId ? 'AND deck_id = ?' : '';
    const base = deckId ? [deckId] : [];
    const due = await db.getAllAsync<CardRow>(
      `SELECT * FROM flashcards WHERE suspended = 0 AND state != ${CardState.New} AND due_at <= ? ${deckFilter}
       ORDER BY CASE WHEN state IN (${CardState.Learning}, ${CardState.Relearning}) THEN 0 ELSE 1 END, due_at, id`,
      [now, ...base],
    );
    const introduced = await flashcardsRepo.introducedToday(db, deckId, now);
    const fresh = await db.getAllAsync<CardRow & { rn: number }>(
      `SELECT * FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY deck_id ORDER BY created_at, id) AS rn
         FROM flashcards WHERE suspended = 0 AND state = ${CardState.New} AND due_at <= ? ${deckFilter}
       ) WHERE rn <= ? ORDER BY created_at, id`,
      [now, ...base, newLimit + extra],
    );
    const allowed = fresh.filter((r) => r.rn <= Math.max(0, newLimit - (introduced.get(r.deck_id) ?? 0)) + extra);
    return [...due, ...allowed].map(mapCard);
  },

  /** Learning cards that become due after `now` but within `until`, soonest first. */
  async upcomingLearning(db: SqlDatabase, deckId: ID | null, now: number, until: number): Promise<Flashcard[]> {
    const rows = await db.getAllAsync<CardRow>(
      `SELECT * FROM flashcards
       WHERE suspended = 0 AND state IN (${CardState.Learning}, ${CardState.Relearning}) AND due_at > ? AND due_at <= ? ${deckId ? 'AND deck_id = ?' : ''}
       ORDER BY due_at, id`,
      deckId ? [now, until, deckId] : [now, until],
    );
    return rows.map(mapCard);
  },

  /** How many cards the study queue would hold now (same rules as `studyQueue`). */
  async dueCount(db: SqlDatabase, deckId: ID | null, now = Date.now()): Promise<DueCount> {
    const deckFilter = deckId ? 'AND deck_id = ?' : '';
    const base = deckId ? [deckId] : [];
    const due = await db.getFirstAsync<{ learning: number | null; review: number | null }>(
      `SELECT SUM(CASE WHEN state IN (${CardState.Learning}, ${CardState.Relearning}) THEN 1 ELSE 0 END) AS learning,
              SUM(CASE WHEN state = ${CardState.Review} THEN 1 ELSE 0 END) AS review
       FROM flashcards WHERE suspended = 0 AND state != ${CardState.New} AND due_at <= ? ${deckFilter}`,
      [now, ...base],
    );
    const freshByDeck = await db.getAllAsync<{ deck_id: string; n: number }>(
      `SELECT deck_id, COUNT(*) AS n FROM flashcards WHERE suspended = 0 AND state = ${CardState.New} AND due_at <= ? ${deckFilter} GROUP BY deck_id`,
      [now, ...base],
    );
    const introduced = await flashcardsRepo.introducedToday(db, deckId, now);
    const fresh = freshByDeck.reduce((sum, r) => sum + newAllowance(r.n, introduced.get(r.deck_id) ?? 0), 0);
    const learning = due?.learning ?? 0;
    const review = due?.review ?? 0;
    return { learning, review, fresh, total: learning + review + fresh };
  },

  /** Saves a review computed by the scheduler, keeping what is needed to undo it. */
  async recordReview(
    db: SqlDatabase,
    card: Flashcard,
    grade: Grade,
    outcome: ReviewOutcome,
    opts: { now?: number; durationMs?: number | null } = {},
  ): Promise<ID> {
    const now = opts.now ?? Date.now();
    const id = createId(now);
    const previous: SrsState = {
      state: card.state,
      dueAt: card.dueAt,
      stability: card.stability,
      stabilityFast: card.stabilityFast,
      difficulty: card.difficulty,
      scheduledDays: card.scheduledDays,
      learningStep: card.learningStep,
      scheduleStatus: card.scheduleStatus,
      reps: card.reps,
      lapses: card.lapses,
      lastReviewAt: card.lastReviewAt,
    };
    const elapsedDays = card.lastReviewAt == null ? 0 : Math.max(0, Math.floor((now - card.lastReviewAt) / 86_400_000));
    const duration = opts.durationMs == null ? null : Math.max(0, Math.round(opts.durationMs));
    await db.transaction(async () => {
      const updated = await db.runAsync(`UPDATE flashcards SET ${SRS_COLUMNS}, updated_at = ? WHERE id = ?`, [...srsParams(outcome.next), now, card.id]);
      if (updated.changes === 0) throw new Error('This card no longer exists');
      await db.runAsync(
        `INSERT INTO flashcard_reviews (id, card_id, rating, state, reviewed_at, elapsed_days, scheduled_days, stability, difficulty, duration_ms, revlog, previous)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          card.id,
          grade,
          card.state,
          now,
          elapsedDays,
          outcome.next.scheduledDays,
          outcome.next.stability,
          outcome.next.difficulty,
          duration,
          JSON.stringify(outcome.revlog),
          JSON.stringify(previous),
        ],
      );
      await recordFlashcardEvidence(db, { reviewId: id, cardId: card.id, grade, previousState: card.state, lastReviewAt: card.lastReviewAt, reviewedAt: now });
    });
    return id;
  },

  /** Undoes a review: restores the card's previous state and deletes the log entry. */
  async undoReview(db: SqlDatabase, reviewId: ID, now = Date.now()): Promise<void> {
    const row = await db.getFirstAsync<{ card_id: string; previous: string | null }>(
      'SELECT card_id, previous FROM flashcard_reviews WHERE id = ?',
      [reviewId],
    );
    if (!row?.previous) throw new Error('This review cannot be undone');
    const previous = JSON.parse(row.previous) as SrsState;
    await db.transaction(async () => {
      await db.runAsync(`UPDATE flashcards SET ${SRS_COLUMNS}, updated_at = ? WHERE id = ?`, [...srsParams(previous), now, row.card_id]);
      await db.runAsync('DELETE FROM flashcard_reviews WHERE id = ?', [reviewId]);
      await removeFlashcardEvidence(db, reviewId);
    });
  },

  async reviewHistory(db: SqlDatabase, opts: { deckId?: ID; cardId?: ID; limit?: number } = {}): Promise<ReviewRecord[]> {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.cardId) {
      where.push('r.card_id = ?');
      params.push(opts.cardId);
    }
    if (opts.deckId) {
      where.push('f.deck_id = ?');
      params.push(opts.deckId);
    }
    params.push(opts.limit ?? 200);
    const rows = await db.getAllAsync<{
      id: string;
      card_id: string;
      front: string;
      rating: number;
      state: number;
      reviewed_at: number;
      scheduled_days: number;
      duration_ms: number | null;
    }>(
      `SELECT r.id, r.card_id, f.front, r.rating, r.state, r.reviewed_at, r.scheduled_days, r.duration_ms
       FROM flashcard_reviews r JOIN flashcards f ON f.id = r.card_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY r.reviewed_at DESC, r.id DESC LIMIT ?`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      cardId: r.card_id,
      front: r.front,
      rating: r.rating as Grade,
      state: r.state,
      reviewedAt: r.reviewed_at,
      scheduledDays: r.scheduled_days,
      durationMs: r.duration_ms,
    }));
  },

  /**
   * Mastery overview: card counts by stage and recall over the last 30 days
   * (share of reviews of already-learned cards that were not "Again").
   */
  async stats(db: SqlDatabase, deckId: ID | null, now = Date.now()) {
    const deckFilter = deckId ? 'WHERE deck_id = ?' : '';
    const counts = await db.getFirstAsync<{
      total: number;
      fresh: number | null;
      learning: number | null;
      young: number | null;
      mastered: number | null;
      suspended: number | null;
    }>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN state = ${CardState.New} THEN 1 ELSE 0 END) AS fresh,
              SUM(CASE WHEN state IN (${CardState.Learning}, ${CardState.Relearning}) THEN 1 ELSE 0 END) AS learning,
              SUM(CASE WHEN state = ${CardState.Review} AND stability < ${MASTERED_STABILITY_DAYS} THEN 1 ELSE 0 END) AS young,
              SUM(CASE WHEN state = ${CardState.Review} AND stability >= ${MASTERED_STABILITY_DAYS} THEN 1 ELSE 0 END) AS mastered,
              SUM(suspended) AS suspended
       FROM flashcards ${deckFilter}`,
      deckId ? [deckId] : [],
    );
    const since = now - 30 * 86_400_000;
    const recall = await db.getFirstAsync<{ reviews: number; passed: number | null }>(
      `SELECT COUNT(*) AS reviews, SUM(CASE WHEN r.rating > 1 THEN 1 ELSE 0 END) AS passed
       FROM flashcard_reviews r JOIN flashcards f ON f.id = r.card_id
       WHERE r.reviewed_at >= ? AND r.state = ${CardState.Review} ${deckId ? 'AND f.deck_id = ?' : ''}`,
      deckId ? [since, deckId] : [since],
    );
    const studiedToday = await db.getFirstAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM flashcard_reviews r JOIN flashcards f ON f.id = r.card_id WHERE r.reviewed_at >= ? ${deckId ? 'AND f.deck_id = ?' : ''}`,
      deckId ? [startOfDay(now), deckId] : [startOfDay(now)],
    );
    return {
      total: counts?.total ?? 0,
      fresh: counts?.fresh ?? 0,
      learning: counts?.learning ?? 0,
      young: counts?.young ?? 0,
      mastered: counts?.mastered ?? 0,
      suspended: counts?.suspended ?? 0,
      reviews30d: recall?.reviews ?? 0,
      recallRate: recall?.reviews ? (recall.passed ?? 0) / recall.reviews : null,
      reviewedToday: studiedToday?.n ?? 0,
    };
  },
};

export type DeckStats = Awaited<ReturnType<typeof flashcardsRepo.stats>>;
