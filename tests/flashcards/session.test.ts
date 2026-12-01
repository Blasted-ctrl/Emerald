/**
 * @jest-environment node
 */
import type { Flashcard } from '@/database/repositories/flashcards';
import { createQueue, remaining, requeue, summarize, takeNext, undoInQueue, type SessionQueue } from '@/features/flashcards/session';
import { CardState, formatInterval, LEARN_AHEAD_MS, newSrsState } from '@/features/flashcards/srs';

const NOW = 1_800_000_000_000;
const MIN = 60_000;

function card(id: string, state: number, dueAt = NOW): Flashcard {
  return {
    ...newSrsState(NOW),
    state,
    dueAt,
    id,
    deckId: 'd',
    front: id,
    back: id,
    frontImage: null,
    backImage: null,
    topic: null,
    sourceType: 'manual',
    sourceRef: null,
    suspended: false,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const ids = (cards: Flashcard[]) => cards.map((c) => c.id);

describe('createQueue', () => {
  it('puts learning first and spreads new cards among reviews', () => {
    const q = createQueue([
      card('l1', CardState.Learning),
      card('r1', CardState.Review),
      card('r2', CardState.Review),
      card('r3', CardState.Review),
      card('r4', CardState.Review),
      card('n1', CardState.New),
    ]);
    expect(ids(q.ready)).toEqual(['l1', 'r1', 'r2', 'n1', 'r3', 'r4']);
  });

  it('keeps upcoming learning cards waiting, soonest first, without duplicates', () => {
    const q = createQueue([card('n1', CardState.New)], [card('l2', CardState.Learning, NOW + 5 * MIN), card('l1', CardState.Learning, NOW + 2 * MIN), card('n1', CardState.New)]);
    expect(ids(q.ready)).toEqual(['n1']);
    expect(ids(q.waiting)).toEqual(['l1', 'l2']);
  });
});

describe('takeNext and requeue', () => {
  it('re-enters learning cards at their due time and shows them early only when nothing else is left', () => {
    let q: SessionQueue = createQueue([card('a', CardState.New), card('b', CardState.New)]);
    let step = takeNext(q, NOW)!;
    expect(step.card.id).toBe('a');
    q = step.queue;

    // "a" rated Again: due in one minute, so it waits.
    q = requeue(q, { ...step.card, state: CardState.Learning, dueAt: NOW + MIN }, NOW);
    expect(ids(q.waiting)).toEqual(['a']);

    step = takeNext(q, NOW + 10_000)!;
    expect(step.card.id).toBe('b');
    q = step.queue;
    // "b" rated Good with a ten-minute step.
    q = requeue(q, { ...step.card, state: CardState.Learning, dueAt: NOW + 10 * MIN }, NOW + 20_000);
    expect(ids(q.waiting)).toEqual(['a', 'b']);

    // Nothing ready yet: the earliest learning card is shown early.
    step = takeNext(q, NOW + 30_000)!;
    expect(step).toMatchObject({ early: true });
    expect(step.card.id).toBe('a');
    q = step.queue;

    // "a" graduates (due in days): it leaves the session.
    q = requeue(q, { ...step.card, state: CardState.Review, dueAt: NOW + 3 * 86_400_000 }, NOW + 40_000);
    expect(ids(q.waiting)).toEqual(['b']);
    step = takeNext(q, NOW + 11 * MIN)!;
    expect(step).toMatchObject({ early: false });
    expect(step.card.id).toBe('b');
    expect(takeNext(step.queue, NOW + 11 * MIN)).toBeNull();
  });

  it('gives a due waiting card priority over the next ready card', () => {
    const q: SessionQueue = { ready: [card('r', CardState.Review)], waiting: [card('l', CardState.Learning, NOW + MIN)] };
    expect(takeNext(q, NOW)!.card.id).toBe('r');
    expect(takeNext(q, NOW + MIN)!.card.id).toBe('l');
  });

  it('drops cards due beyond the learn-ahead window', () => {
    const q = requeue({ ready: [], waiting: [] }, card('x', CardState.Relearning, NOW + LEARN_AHEAD_MS + 1), NOW);
    expect(q.waiting).toHaveLength(0);
  });
});

describe('undoInQueue', () => {
  it('removes the rated copy and returns the showing card to the front', () => {
    const rated = card('a', CardState.Learning, NOW + MIN);
    const showing = card('b', CardState.New);
    const q: SessionQueue = { ready: [card('c', CardState.New)], waiting: [rated] };
    const restored = card('a', CardState.New);
    const next = undoInQueue(q, restored, showing);
    expect(ids(next.ready)).toEqual(['b', 'c']);
    expect(next.waiting).toHaveLength(0);
  });
});

describe('remaining and summarize', () => {
  it('counts each card once by kind', () => {
    const q: SessionQueue = { ready: [card('n', CardState.New), card('r', CardState.Review)], waiting: [card('l', CardState.Learning, NOW + MIN)] };
    expect(remaining(q, card('cur', CardState.Relearning))).toEqual({ fresh: 1, learning: 2, review: 1 });
  });

  it('summarises answers', () => {
    const s = summarize([
      { cardId: 'a', grade: 1, stateBefore: CardState.New, durationMs: 1000 },
      { cardId: 'a', grade: 3, stateBefore: CardState.Learning, durationMs: 2000 },
      { cardId: 'b', grade: 4, stateBefore: CardState.Review, durationMs: 3000 },
    ]);
    expect(s).toMatchObject({ answers: 3, cards: 2, newCards: 1, totalMs: 6000 });
    expect(s.recall).toBeCloseTo(2 / 3);
    expect(summarize([]).recall).toBeNull();
  });
});

describe('formatInterval', () => {
  it('formats short and long intervals', () => {
    expect(formatInterval(30_000)).toBe('<1m');
    expect(formatInterval(10 * MIN)).toBe('10m');
    expect(formatInterval(3 * 3_600_000)).toBe('3h');
    expect(formatInterval(4 * 86_400_000)).toBe('4d');
  });
});
