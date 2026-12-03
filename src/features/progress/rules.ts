/**
 * Progression rules. Four separate measures, never mixed:
 *
 * - XP measures engagement: real study minutes, flashcard reviews and
 *   finished practice exams, each with a daily cap so repetition cannot farm it.
 * - Rank is a milestone ladder over lifetime XP.
 * - Facets are a cosmetic currency, earned only from quests and achievements.
 * - Mastery (ability) lives in the learner model and is never bought or
 *   inferred from XP.
 *
 * Nothing here punishes a break: there are no streak resets, no expiring
 * rewards and nothing is lost by missing a day. See RESEARCH.md.
 */

export type DayActivity = {
  /** Local midnight. */
  day: number;
  studyMinutes: number;
  focusBlocks: number;
  reviews: number;
  /** Submitted practice-exam attempts, score as a fraction 0–1 when graded. */
  attempts: { score: number | null }[];
  questionsAnswered: number;
};

export const XP_CAPS = {
  studyMinutesPerDay: 240,
  reviewsPerDay: 120,
  attemptsPerDay: 3,
} as const;

/** XP per finished attempt: a base for finishing plus up to the same again for the score. */
export const XP_PER_ATTEMPT = 20;

export type XpBreakdown = { study: number; reviews: number; practice: number; total: number };

export function xpForDay(a: DayActivity): XpBreakdown {
  const study = Math.min(Math.floor(a.studyMinutes), XP_CAPS.studyMinutesPerDay);
  const reviews = Math.min(a.reviews, XP_CAPS.reviewsPerDay);
  const practice = a.attempts
    .slice(0, XP_CAPS.attemptsPerDay)
    .reduce((sum, at) => sum + XP_PER_ATTEMPT + Math.round(XP_PER_ATTEMPT * Math.max(0, Math.min(1, at.score ?? 0))), 0);
  return { study, reviews, practice, total: study + reviews + practice };
}

export function totalXp(days: readonly DayActivity[]): XpBreakdown {
  const out = { study: 0, reviews: 0, practice: 0, total: 0 };
  for (const d of days) {
    const x = xpForDay(d);
    out.study += x.study;
    out.reviews += x.reviews;
    out.practice += x.practice;
    out.total += x.total;
  }
  return out;
}

export type RankId = 'seed' | 'sprout' | 'jade' | 'emerald' | 'scholar' | 'sage' | 'architect' | 'luminary';

export type Rank = { id: RankId; label: string; minXp: number; facets: number };

/** Milestones. `facets` is the emblem's polygon side count. */
export const RANKS: readonly Rank[] = [
  { id: 'seed', label: 'Seed', minXp: 0, facets: 3 },
  { id: 'sprout', label: 'Sprout', minXp: 300, facets: 4 },
  { id: 'jade', label: 'Jade', minXp: 1200, facets: 5 },
  { id: 'emerald', label: 'Emerald', minXp: 3000, facets: 6 },
  { id: 'scholar', label: 'Scholar', minXp: 7000, facets: 7 },
  { id: 'sage', label: 'Sage', minXp: 14000, facets: 8 },
  { id: 'architect', label: 'Architect', minXp: 25000, facets: 10 },
  { id: 'luminary', label: 'Luminary', minXp: 40000, facets: 12 },
];

export function rankFor(xp: number): { rank: Rank; next: Rank | null; progress: number } {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1]!.minXp) i++;
  const rank = RANKS[i]!;
  const next = RANKS[i + 1] ?? null;
  const progress = next ? (xp - rank.minXp) / (next.minXp - rank.minXp) : 1;
  return { rank, next, progress: Math.max(0, Math.min(1, progress)) };
}

// ---------------------------------------------------------------- quests

export type QuestKind =
  | 'study_minutes'
  | 'reviews'
  | 'questions'
  | 'focus_blocks'
  | 'study_days'
  | 'week_minutes'
  | 'week_attempts';

export type QuestPeriod = 'daily' | 'weekly';

export type QuestTemplate = {
  kind: QuestKind;
  period: QuestPeriod;
  /** `{n}` is replaced with the target. */
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  reward: number;
};

export const QUEST_TEMPLATES: Record<QuestKind, QuestTemplate> = {
  study_minutes: { kind: 'study_minutes', period: 'daily', label: 'Study for {n} minutes', unit: 'min', min: 15, max: 240, step: 5, reward: 10 },
  reviews: { kind: 'reviews', period: 'daily', label: 'Review {n} flashcards', unit: 'cards', min: 10, max: 200, step: 5, reward: 10 },
  questions: { kind: 'questions', period: 'daily', label: 'Answer {n} practice questions', unit: 'questions', min: 3, max: 50, step: 1, reward: 10 },
  focus_blocks: { kind: 'focus_blocks', period: 'daily', label: 'Finish {n} focus blocks', unit: 'blocks', min: 1, max: 8, step: 1, reward: 10 },
  study_days: { kind: 'study_days', period: 'weekly', label: 'Study on {n} different days', unit: 'days', min: 2, max: 7, step: 1, reward: 30 },
  week_minutes: { kind: 'week_minutes', period: 'weekly', label: 'Study {n} min this week', unit: 'min', min: 60, max: 2400, step: 30, reward: 30 },
  week_attempts: { kind: 'week_attempts', period: 'weekly', label: 'Finish {n} practice exams', unit: 'exams', min: 1, max: 10, step: 1, reward: 30 },
};

export function questLabel(kind: QuestKind, target: number): string {
  return QUEST_TEMPLATES[kind].label.replace('{n}', String(target));
}

export function clampTarget(kind: QuestKind, target: number): number {
  const t = QUEST_TEMPLATES[kind];
  const stepped = Math.round(target / t.step) * t.step;
  return Math.max(t.min, Math.min(t.max, stepped));
}

/**
 * Editing a target is always allowed. Lowering it below the suggested
 * target lowers the reward in proportion, so the cosmetic currency cannot be
 * farmed with trivial quests; raising it never raises the reward.
 */
export function rewardFor(kind: QuestKind, target: number, suggested: number): number {
  const base = QUEST_TEMPLATES[kind].reward;
  if (target >= suggested) return base;
  return Math.max(2, Math.floor((base * target) / Math.max(1, suggested)));
}

export type QuestContext = {
  dailyGoalMinutes: number;
  weeklyGoalMinutes: number;
  cardCount: number;
  questionCount: number;
  /** Mean study minutes over the last seven days that had any study. */
  recentDailyMinutes: number;
};

/** Suggested daily and weekly quests, only for things the student actually has. */
export function suggestQuests(period: QuestPeriod, ctx: QuestContext): { kind: QuestKind; target: number }[] {
  if (period === 'daily') {
    const minutes = clampTarget('study_minutes', ctx.recentDailyMinutes > 0 ? Math.min(ctx.dailyGoalMinutes, ctx.recentDailyMinutes + 10) : Math.min(ctx.dailyGoalMinutes, 45));
    const out: { kind: QuestKind; target: number }[] = [{ kind: 'study_minutes', target: minutes }];
    if (ctx.cardCount > 0) out.push({ kind: 'reviews', target: clampTarget('reviews', Math.min(30, ctx.cardCount)) });
    if (ctx.questionCount > 0) out.push({ kind: 'questions', target: clampTarget('questions', Math.min(8, ctx.questionCount)) });
    if (out.length < 3) out.push({ kind: 'focus_blocks', target: 2 });
    return out.slice(0, 3);
  }
  const out: { kind: QuestKind; target: number }[] = [
    { kind: 'study_days', target: 4 },
    { kind: 'week_minutes', target: clampTarget('week_minutes', ctx.weeklyGoalMinutes) },
  ];
  if (ctx.questionCount > 0) out.push({ kind: 'week_attempts', target: 2 });
  return out;
}

/** Progress of a quest from the activity days inside its period. */
export function questProgress(kind: QuestKind, days: readonly DayActivity[]): number {
  switch (kind) {
    case 'study_minutes':
    case 'week_minutes':
      return Math.floor(days.reduce((s, d) => s + d.studyMinutes, 0));
    case 'reviews':
      return days.reduce((s, d) => s + d.reviews, 0);
    case 'questions':
      return days.reduce((s, d) => s + d.questionsAnswered, 0);
    case 'focus_blocks':
      return days.reduce((s, d) => s + d.focusBlocks, 0);
    case 'study_days':
      return days.filter((d) => d.studyMinutes >= 10).length;
    case 'week_attempts':
      return days.reduce((s, d) => s + d.attempts.length, 0);
  }
}

// ---------------------------------------------------------- achievements

export type LifetimeStats = {
  studyMinutes: number;
  studyDays: number;
  longestSessionMinutes: number;
  reviews: number;
  attempts: number;
  bestScore: number | null;
  notebooks: number;
  libraryItems: number;
  cardsCreated: number;
};

export type Achievement = {
  id: string;
  title: string;
  description: string;
  reward: number;
  test: (s: LifetimeStats) => boolean;
};

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first-hour', title: 'First hour', description: 'Log one hour of study', reward: 20, test: (s) => s.studyMinutes >= 60 },
  { id: 'ten-hours', title: 'Ten hours', description: 'Log ten hours of study', reward: 40, test: (s) => s.studyMinutes >= 600 },
  { id: 'fifty-hours', title: 'Fifty hours', description: 'Log fifty hours of study', reward: 80, test: (s) => s.studyMinutes >= 3000 },
  { id: 'hundred-hours', title: 'Hundred hours', description: 'Log one hundred hours of study', reward: 120, test: (s) => s.studyMinutes >= 6000 },
  { id: 'deep-focus', title: 'Deep focus', description: 'Study for 90 minutes in one session', reward: 30, test: (s) => s.longestSessionMinutes >= 90 },
  { id: 'ten-days', title: 'Ten study days', description: 'Study on ten different days', reward: 40, test: (s) => s.studyDays >= 10 },
  { id: 'fifty-days', title: 'Fifty study days', description: 'Study on fifty different days', reward: 100, test: (s) => s.studyDays >= 50 },
  { id: 'first-review', title: 'First recall', description: 'Review your first flashcard', reward: 10, test: (s) => s.reviews >= 1 },
  { id: 'reviews-500', title: 'Five hundred recalls', description: 'Review 500 flashcards', reward: 50, test: (s) => s.reviews >= 500 },
  { id: 'reviews-2000', title: 'Two thousand recalls', description: 'Review 2,000 flashcards', reward: 100, test: (s) => s.reviews >= 2000 },
  { id: 'deck-builder', title: 'Deck builder', description: 'Write 50 flashcards', reward: 30, test: (s) => s.cardsCreated >= 50 },
  { id: 'first-exam', title: 'First practice exam', description: 'Finish a practice exam', reward: 20, test: (s) => s.attempts >= 1 },
  { id: 'exam-80', title: 'Solid result', description: 'Score 80% or more on a practice exam', reward: 40, test: (s) => (s.bestScore ?? 0) >= 0.8 },
  { id: 'exam-full', title: 'Full marks', description: 'Score 100% on a practice exam', reward: 60, test: (s) => (s.bestScore ?? 0) >= 0.9999 },
  { id: 'first-notebook', title: 'First notebook', description: 'Create a notebook', reward: 10, test: (s) => s.notebooks >= 1 },
  { id: 'library-10', title: 'Growing library', description: 'Keep ten notebooks and documents', reward: 30, test: (s) => s.libraryItems >= 10 },
];

// ------------------------------------------------------------------ shop

export type ShopItem = {
  id: string;
  kind: 'banner' | 'frame';
  label: string;
  price: number;
};

export const DEFAULT_BANNER = 'banner-plain';
export const DEFAULT_FRAME = 'frame-none';

/** Cosmetics only. Fixed prices, always available, bought with earned Facets. */
export const SHOP: readonly ShopItem[] = [
  { id: 'banner-plain', kind: 'banner', label: 'Plain', price: 0 },
  { id: 'banner-facets', kind: 'banner', label: 'Facets', price: 60 },
  { id: 'banner-contour', kind: 'banner', label: 'Contour lines', price: 60 },
  { id: 'banner-grid', kind: 'banner', label: 'Graph paper', price: 40 },
  { id: 'banner-orbit', kind: 'banner', label: 'Orbits', price: 80 },
  { id: 'banner-circuit', kind: 'banner', label: 'Circuit', price: 100 },
  { id: 'banner-waves', kind: 'banner', label: 'Waves', price: 80 },
  { id: 'frame-none', kind: 'frame', label: 'None', price: 0 },
  { id: 'frame-ring', kind: 'frame', label: 'Ring', price: 40 },
  { id: 'frame-facet', kind: 'frame', label: 'Faceted', price: 80 },
  { id: 'frame-double', kind: 'frame', label: 'Double ring', price: 120 },
];

export function shopItem(id: string): ShopItem | undefined {
  return SHOP.find((i) => i.id === id);
}

/** Titles shown under the name: every rank reached, plus achievement titles. */
export function availableTitles(rankIndex: number, unlocked: ReadonlySet<string>): string[] {
  const ranks = RANKS.slice(0, rankIndex + 1).map((r) => r.label);
  const extra = ACHIEVEMENTS.filter((a) => unlocked.has(a.id) && a.reward >= 60).map((a) => a.title);
  return [...ranks, ...extra];
}
