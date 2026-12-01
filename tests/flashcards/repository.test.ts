/**
 * @jest-environment node
 */
import { flashcardsRepo, newAllowance } from '@/database/repositories/flashcards';
import { libraryRepo } from '@/database/repositories/library';
import { CardState, NEW_CARDS_PER_DAY, previewCard, reviewCard, type Grade } from '@/features/flashcards/srs';

import { createTestDb, type NodeSqlDatabase } from '../helpers/nodeDb';

// Noon on a fixed day keeps "today" stable in any time zone.
const T0 = new Date(2026, 10, 2, 12, 0, 0).getTime();
const MIN = 60_000;
const DAY = 86_400_000;

async function seed(db: NodeSqlDatabase, n: number, opts: { deckName?: string; now?: number } = {}) {
  const deckId = await flashcardsRepo.createDeck(db, { name: opts.deckName ?? 'Signals', courseId: null }, opts.now ?? T0);
  const ids = await flashcardsRepo.createCards(
    db,
    deckId,
    Array.from({ length: n }, (_, i) => ({ front: `Q${i + 1}`, back: `A${i + 1}` })),
    opts.now ?? T0,
  );
  return { deckId, ids };
}

async function rate(db: NodeSqlDatabase, cardId: string, grade: Grade, now: number) {
  const card = (await flashcardsRepo.getCard(db, cardId))!;
  const outcome = await reviewCard(card.id, card, grade, now);
  const reviewId = await flashcardsRepo.recordReview(db, card, grade, outcome, { now, durationMs: 4200 });
  return { reviewId, before: card, after: (await flashcardsRepo.getCard(db, cardId))! };
}

describe('decks', () => {
  it('creates, lists with counts, updates and validates', async () => {
    const db = await createTestDb();
    await expect(flashcardsRepo.createDeck(db, { name: '  ', courseId: null })).rejects.toThrow(/name/);
    const { deckId } = await seed(db, 3);
    let [deck] = await flashcardsRepo.listDecks(db, {}, T0 + MIN);
    expect(deck).toMatchObject({ id: deckId, name: 'Signals', total: 3, due: 0, fresh: 3, newToday: 3, mastered: 0, courseName: null });

    await db.runAsync("INSERT INTO courses (id, name, code, color, icon, created_at, updated_at) VALUES ('c1', 'Control', 'EE301', '#3B82F6', 'cpu', 0, 0)");
    await flashcardsRepo.updateDeck(db, deckId, { name: 'Laplace', description: ' Tables ', courseId: 'c1' }, T0 + 2 * MIN);
    deck = (await flashcardsRepo.getDeck(db, deckId, T0 + 2 * MIN))!;
    expect(deck).toMatchObject({ name: 'Laplace', description: 'Tables', courseId: 'c1', courseName: 'Control', courseColor: '#3B82F6' });
    expect(await flashcardsRepo.listDecks(db, { courseId: 'c1' }, T0)).toHaveLength(1);
    expect(await flashcardsRepo.listDecks(db, { courseId: 'other' }, T0)).toHaveLength(0);
  });

  it('cascades cards and reviews on deck delete and returns image files', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, 2);
    await flashcardsRepo.createCards(db, deckId, [{ front: '', back: 'x', frontImage: 'file:///img/a.jpg', backImage: 'file:///img/b.jpg' }], T0);
    await rate(db, ids[0]!, 3, T0 + MIN);
    const images = await flashcardsRepo.removeDeck(db, deckId);
    expect(images.sort()).toEqual(['file:///img/a.jpg', 'file:///img/b.jpg']);
    expect(await db.getFirstAsync('SELECT * FROM flashcards')).toBeNull();
    expect(await db.getFirstAsync('SELECT * FROM flashcard_reviews')).toBeNull();
  });
});

describe('cards', () => {
  it('validates, creates in order with source and edits/moves', async () => {
    const db = await createTestDb();
    const { deckId } = await seed(db, 0);
    const other = await flashcardsRepo.createDeck(db, { name: 'Other', courseId: null }, T0);
    await expect(flashcardsRepo.createCards(db, deckId, [{ front: ' ', back: 'b' }])).rejects.toThrow(/front/);
    await expect(flashcardsRepo.createCards(db, deckId, [{ front: 'f', back: '' }])).rejects.toThrow(/back/);
    const ids = await flashcardsRepo.createCards(
      db,
      deckId,
      [
        { front: ' $e^{i\\pi}$ ', back: '-1', topic: ' Complex ', sourceType: 'ai', sourceRef: '[Notes, page 3]' },
        { front: 'Second', back: 'B' },
      ],
      T0,
    );
    const cards = await flashcardsRepo.listCards(db, deckId);
    expect(cards.map((c) => c.id)).toEqual(ids);
    expect(cards[0]).toMatchObject({ front: '$e^{i\\pi}$', topic: 'Complex', sourceType: 'ai', sourceRef: '[Notes, page 3]', state: CardState.New, suspended: false });
    expect(cards[1]).toMatchObject({ sourceType: 'manual', sourceRef: null, topic: null });

    await flashcardsRepo.updateCard(db, ids[1]!, { front: 'Edited', back: 'B2', backImage: 'file:///x.jpg', deckId: other }, T0 + 1);
    expect(await flashcardsRepo.getCard(db, ids[1]!)).toMatchObject({ front: 'Edited', back: 'B2', backImage: 'file:///x.jpg', deckId: other });
    expect(await flashcardsRepo.removeCard(db, ids[1]!)).toEqual(['file:///x.jpg']);
    expect(await flashcardsRepo.getCard(db, ids[1]!)).toBeNull();
  });
});

describe('study queue', () => {
  it('orders learning, then most overdue reviews, then new cards in creation order', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, 6);
    const [a, b, c, d] = ids as [string, string, string, string];
    // Graduate a and b to review, put c into learning.
    await rate(db, a, 4, T0);
    await rate(db, b, 4, T0 + 1);
    await rate(db, c, 1, T0 + 2);
    const later = T0 + 60 * DAY;
    const queue = await flashcardsRepo.studyQueue(db, deckId, { now: later });
    const states = queue.map((q) => q.state);
    expect(states[0]).toBe(CardState.Learning);
    expect(queue[0]!.id).toBe(c);
    // a was scheduled first (earlier due), so it is more overdue.
    const reviewIds = queue.filter((q) => q.state === CardState.Review).map((q) => q.id);
    expect(reviewIds).toEqual([a, b].sort((x, y) => queue.find((q) => q.id === x)!.dueAt - queue.find((q) => q.id === y)!.dueAt));
    expect(queue.filter((q) => q.state === CardState.New).map((q) => q.id)).toEqual([d, ids[4], ids[5]]);
  });

  it('excludes suspended cards everywhere', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, 3);
    await flashcardsRepo.setSuspended(db, ids[1]!, true);
    const queue = await flashcardsRepo.studyQueue(db, deckId, { now: T0 + MIN });
    expect(queue.map((q) => q.id)).toEqual([ids[0], ids[2]]);
    expect(await flashcardsRepo.dueCount(db, deckId, T0 + MIN)).toEqual({ learning: 0, review: 0, fresh: 2, total: 2 });
    expect((await flashcardsRepo.getDeck(db, deckId, T0 + MIN))!.fresh).toBe(2);
    expect((await flashcardsRepo.stats(db, deckId, T0 + MIN)).suspended).toBe(1);
  });

  it('limits new cards per deck per day and agrees with the dashboard count', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, NEW_CARDS_PER_DAY + 5);
    await seed(db, 2, { deckName: 'Other' });
    const now = T0 + MIN;
    expect((await flashcardsRepo.studyQueue(db, deckId, { now })).length).toBe(NEW_CARDS_PER_DAY);

    // Introduce three new cards today: the allowance drops by three, learning cards appear.
    for (const id of ids.slice(0, 3)) await rate(db, id, 3, now);
    const after = T0 + 2 * DAY / 24; // two hours later, same day
    const queue = await flashcardsRepo.studyQueue(db, deckId, { now: after });
    expect(queue.filter((q) => q.state === CardState.New)).toHaveLength(NEW_CARDS_PER_DAY - 3);
    const count = await flashcardsRepo.dueCount(db, deckId, after);
    expect(count.total).toBe(queue.length);
    expect((await flashcardsRepo.getDeck(db, deckId, after))!.newToday).toBe(NEW_CARDS_PER_DAY - 3);

    // Extra new cards beyond the limit when asked for.
    expect((await flashcardsRepo.studyQueue(db, deckId, { now: after, extraNew: 10 })).filter((q) => q.state === CardState.New)).toHaveLength(
      NEW_CARDS_PER_DAY - 3 + 5,
    );

    const all = await flashcardsRepo.studyQueue(db, null, { now: after });
    const allCount = await flashcardsRepo.dueCount(db, null, after);
    expect(allCount.total).toBe(all.length);
    expect(await libraryRepo.flashcardsDue(db, after)).toBe(all.length);

    // The next day the full allowance is back.
    const tomorrow = T0 + DAY;
    expect((await flashcardsRepo.dueCount(db, deckId, tomorrow)).fresh).toBe(NEW_CARDS_PER_DAY);
  });

  it('lists learning cards that come due shortly', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, 2);
    const { after } = await rate(db, ids[0]!, 1, T0);
    expect(after.dueAt).toBeGreaterThan(T0);
    expect((await flashcardsRepo.upcomingLearning(db, deckId, T0, T0 + 30 * MIN)).map((c) => c.id)).toEqual([ids[0]]);
    expect(await flashcardsRepo.upcomingLearning(db, deckId, T0, T0 + 1000)).toHaveLength(after.dueAt <= T0 + 1000 ? 1 : 0);
  });
});

describe('reviews', () => {
  it('updates the memory state, logs history and previews intervals', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, 1);
    const card = (await flashcardsRepo.getCard(db, ids[0]!))!;
    const preview = await previewCard(card.id, card, T0);
    expect(Object.keys(preview).sort()).toEqual(['1', '2', '3', '4']);
    expect(preview[1]).toBeLessThanOrEqual(preview[3]);
    expect(preview[3]).toBeLessThanOrEqual(preview[4]);

    const { after } = await rate(db, card.id, 3, T0);
    expect(after.state).not.toBe(CardState.New);
    expect(after.reps).toBe(1);
    expect(after.lastReviewAt).toBe(T0);
    expect(after.dueAt).toBeGreaterThan(T0);
    expect(after.stability).toBeGreaterThan(0);

    const history = await flashcardsRepo.reviewHistory(db, { deckId });
    expect(history).toEqual([
      expect.objectContaining({ cardId: card.id, front: 'Q1', rating: 3, state: CardState.New, reviewedAt: T0, durationMs: 4200 }),
    ]);
    const stats = await flashcardsRepo.stats(db, deckId, T0 + MIN);
    expect(stats).toMatchObject({ total: 1, fresh: 0, reviewedToday: 1 });
    expect(stats.learning + stats.young + stats.mastered).toBe(1);
  });

  it('undo restores the card exactly and removes the log entry', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, 1);
    await rate(db, ids[0]!, 4, T0);
    const before = (await flashcardsRepo.getCard(db, ids[0]!))!;
    const { reviewId } = await rate(db, ids[0]!, 1, T0 + 10 * DAY);
    const changed = (await flashcardsRepo.getCard(db, ids[0]!))!;
    expect(changed.lapses).toBe(before.lapses + 1);

    await flashcardsRepo.undoReview(db, reviewId, T0 + 10 * DAY + MIN);
    const restored = (await flashcardsRepo.getCard(db, ids[0]!))!;
    const { updatedAt: _a, ...restoredState } = restored;
    const { updatedAt: _b, ...beforeState } = before;
    expect(restoredState).toEqual(beforeState);
    expect(await flashcardsRepo.reviewHistory(db, { deckId })).toHaveLength(1);
    await expect(flashcardsRepo.undoReview(db, reviewId)).rejects.toThrow(/cannot be undone/);
  });

  it('computes 30-day recall from reviews of learned cards and resets progress', async () => {
    const db = await createTestDb();
    const { deckId, ids } = await seed(db, 2);
    for (const id of ids) await rate(db, id, 4, T0);
    await rate(db, ids[0]!, 3, T0 + 20 * DAY);
    await rate(db, ids[1]!, 1, T0 + 20 * DAY);
    const stats = await flashcardsRepo.stats(db, deckId, T0 + 21 * DAY);
    expect(stats.reviews30d).toBe(2);
    expect(stats.recallRate).toBeCloseTo(0.5);
    expect((await flashcardsRepo.stats(db, deckId, T0 + 60 * DAY)).recallRate).toBeNull();

    await flashcardsRepo.resetCard(db, ids[0]!, T0 + 21 * DAY);
    expect(await flashcardsRepo.getCard(db, ids[0]!)).toMatchObject({ state: CardState.New, reps: 0, lapses: 0, lastReviewAt: null, stability: 0 });
  });

  it('refuses to record a review for a deleted card', async () => {
    const db = await createTestDb();
    const { ids } = await seed(db, 1);
    const card = (await flashcardsRepo.getCard(db, ids[0]!))!;
    const outcome = await reviewCard(card.id, card, 3, T0);
    await flashcardsRepo.removeCard(db, card.id);
    await expect(flashcardsRepo.recordReview(db, card, 3, outcome, { now: T0 })).rejects.toThrow(/no longer exists/);
    expect(await db.getFirstAsync('SELECT * FROM flashcard_reviews')).toBeNull();
  });
});

describe('newAllowance', () => {
  it('never goes negative and never exceeds what is left', () => {
    expect(newAllowance(5, 0)).toBe(5);
    expect(newAllowance(50, 0)).toBe(NEW_CARDS_PER_DAY);
    expect(newAllowance(50, NEW_CARDS_PER_DAY + 3)).toBe(0);
  });
});
