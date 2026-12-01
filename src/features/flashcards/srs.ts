import { DefaultScheduler, Rating } from 'ts-fsrs';

/**
 * Spaced repetition with FSRS (ts-fsrs, FSRS-7 model). The scheduler is
 * created once; review results are pure data the repository stores.
 */

export type Grade = 1 | 2 | 3 | 4;

export const GRADES: { grade: Grade; label: string; key: string }[] = [
  { grade: 1, label: 'Again', key: '1' },
  { grade: 2, label: 'Hard', key: '2' },
  { grade: 3, label: 'Good', key: '3' },
  { grade: 4, label: 'Easy', key: '4' },
];

/** FSRS card states. */
export const CardState = { New: 0, Learning: 1, Review: 2, Relearning: 3 } as const;

/** The memory state stored in the flashcards table. */
export type SrsState = {
  state: number;
  dueAt: number;
  stability: number;
  stabilityFast: number;
  difficulty: number;
  scheduledDays: number;
  learningStep: number;
  scheduleStatus: string;
  reps: number;
  lapses: number;
  lastReviewAt: number | null;
};

export type ReviewOutcome = { next: SrsState; revlog: Record<string, unknown> };

/** Stability (days) after which a card counts as mastered. */
export const MASTERED_STABILITY_DAYS = 21;

/** New cards introduced per deck per calendar day. */
export const NEW_CARDS_PER_DAY = 20;

/**
 * Learning cards due within this window stay in a running session: they come
 * back at their due time, or early when nothing else is left to study.
 */
export const LEARN_AHEAD_MS = 20 * 60_000;

export const STATE_LABELS: Record<number, string> = {
  [CardState.New]: 'New',
  [CardState.Learning]: 'Learning',
  [CardState.Review]: 'Review',
  [CardState.Relearning]: 'Relearning',
};

export const isLearning = (state: number) => state === CardState.Learning || state === CardState.Relearning;

function createScheduler() {
  return DefaultScheduler({
    version: 'FSRS-7',
    // Keep the 1m/10m learning steps for new cards instead of letting the
    // model jump straight to multi-day intervals.
    allowModelOverride: false,
    desiredRetention: 0.9,
    enableShortTerm: true,
    learningSteps: ['1m', '10m'],
    relearningSteps: ['10m'],
    enableFuzz: true,
    maximumInterval: 3650,
  });
}

type Scheduler = Awaited<ReturnType<typeof createScheduler>>;
type SchedulerCard = Parameters<Scheduler['review']>[0]['card'];

let schedulerPromise: Promise<Scheduler> | null = null;

export function getScheduler(): Promise<Scheduler> {
  if (!schedulerPromise) {
    schedulerPromise = createScheduler();
    schedulerPromise.catch(() => {
      schedulerPromise = null;
    });
  }
  return schedulerPromise;
}

export function newSrsState(now: number): SrsState {
  return {
    state: CardState.New,
    dueAt: now,
    stability: 0,
    stabilityFast: 0,
    difficulty: 0,
    scheduledDays: 0,
    learningStep: 0,
    scheduleStatus: 'new',
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
  };
}

function toCard(id: string, s: SrsState): SchedulerCard {
  return {
    stability: s.stability,
    stabilityFast: s.stabilityFast,
    difficulty: s.difficulty,
    state: s.state,
    scheduleStatus: s.scheduleStatus,
    dueAt: new Date(s.dueAt),
    lastReviewAt: s.lastReviewAt == null ? null : new Date(s.lastReviewAt),
    cardId: id,
    reps: s.reps,
    lapses: s.lapses,
    scheduledDays: s.scheduledDays,
    learningStep: s.learningStep,
  } as SchedulerCard;
}

function time(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

function fromCard(card: SchedulerCard): SrsState {
  const c = card as unknown as Record<string, unknown>;
  return {
    state: Number(c.state ?? 0),
    dueAt: time(c.dueAt) ?? Date.now(),
    stability: Number(c.stability ?? 0),
    stabilityFast: Number(c.stabilityFast ?? 0),
    difficulty: Number(c.difficulty ?? 0),
    scheduledDays: Number(c.scheduledDays ?? 0),
    learningStep: Number(c.learningStep ?? 0),
    scheduleStatus: String(c.scheduleStatus ?? 'new'),
    reps: Number(c.reps ?? 0),
    lapses: Number(c.lapses ?? 0),
    lastReviewAt: time(c.lastReviewAt),
  };
}

const RATING: Record<Grade, typeof Rating.Again | typeof Rating.Hard | typeof Rating.Good | typeof Rating.Easy> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

export async function reviewCard(id: string, state: SrsState, grade: Grade, now: number): Promise<ReviewOutcome> {
  const scheduler = await getScheduler();
  const result = scheduler.review({ card: toCard(id, state), grade: RATING[grade], now: new Date(now) });
  const revlog = JSON.parse(JSON.stringify(result.revlog)) as Record<string, unknown>;
  return { next: fromCard(result.card), revlog };
}

/** When each grade would schedule the card next, for the rating buttons. */
export async function previewCard(id: string, state: SrsState, now: number): Promise<Record<Grade, number>> {
  const scheduler = await getScheduler();
  const out = {} as Record<Grade, number>;
  for (const item of scheduler.preview({ card: toCard(id, state), now: new Date(now) })) {
    const grade = Number(item.grade) as Grade;
    out[grade] = time((item.card as unknown as Record<string, unknown>).dueAt) ?? now;
  }
  return out;
}

/** Estimated probability of recalling the card now (0–1); 0 for new cards. */
export async function recallProbability(id: string, state: SrsState, now: number): Promise<number> {
  if (state.state === CardState.New || state.lastReviewAt == null) return 0;
  const scheduler = await getScheduler();
  const elapsed = Math.max(0, scheduler.chrono.difference(new Date(state.lastReviewAt), new Date(now)));
  return scheduler.model.forgettingCurve(toCard(id, state) as Parameters<Scheduler['model']['forgettingCurve']>[0], elapsed);
}

/** "<1m", "10m", "3h", "4d", "2.5mo", "1.2y". */
export function formatInterval(ms: number): string {
  const minutes = ms / 60_000;
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.round(hours)}h`;
  const days = hours / 24;
  if (days < 30) return `${Math.round(days)}d`;
  const months = days / 30.4;
  if (months < 12) return `${months < 10 ? Math.round(months * 10) / 10 : Math.round(months)}mo`;
  const years = days / 365;
  return `${Math.round(years * 10) / 10}y`;
}
