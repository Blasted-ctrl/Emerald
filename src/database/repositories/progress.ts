import {
  ACHIEVEMENTS,
  DEFAULT_BANNER,
  DEFAULT_FRAME,
  QUEST_TEMPLATES,
  clampTarget,
  questProgress,
  rewardFor,
  shopItem,
  suggestQuests,
  type DayActivity,
  type LifetimeStats,
  type QuestKind,
  type QuestPeriod,
} from '@/features/progress/rules';
import { addDays, startOfDay, startOfWeek } from '@/utils/date';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';
import { settingsRepo } from './settings';

export type Quest = {
  id: string;
  period: QuestPeriod;
  periodStart: number;
  kind: QuestKind;
  target: number;
  suggested: number;
  reward: number;
  status: 'active' | 'completed' | 'dismissed';
  completedAt: number | null;
  progress: number;
};

export type ProfilePrefs = { banner: string; frame: string; title: string | null };

const DEFAULT_PROFILE: ProfilePrefs = { banner: DEFAULT_BANNER, frame: DEFAULT_FRAME, title: null };
const PROFILE_KEY = 'profile';

type QuestRow = {
  id: string;
  period: QuestPeriod;
  period_start: number;
  kind: QuestKind;
  target: number;
  suggested: number;
  reward: number;
  status: Quest['status'];
  completed_at: number | null;
};

function emptyDay(day: number): DayActivity {
  return { day, studyMinutes: 0, focusBlocks: 0, reviews: 0, attempts: [], questionsAnswered: 0 };
}

export const progressRepo = {
  /**
   * Study activity grouped by local day, oldest first. Every number comes
   * from stored sessions, reviews and submitted attempts.
   */
  async activity(db: SqlDatabase, from = 0, to = Number.MAX_SAFE_INTEGER): Promise<DayActivity[]> {
    const days = new Map<number, DayActivity>();
    const at = (ts: number) => {
      const d = startOfDay(ts);
      let a = days.get(d);
      if (!a) {
        a = emptyDay(d);
        days.set(d, a);
      }
      return a;
    };
    const sessions = await db.getAllAsync<{ started_at: number; duration_seconds: number; kind: string; completed: number }>(
      'SELECT started_at, duration_seconds, kind, completed FROM study_sessions WHERE started_at >= ? AND started_at < ?',
      [from, to],
    );
    for (const s of sessions) {
      const a = at(s.started_at);
      a.studyMinutes += s.duration_seconds / 60;
      // A focus block counts when a Pomodoro block ran to its end and lasted long enough to mean it.
      if (s.kind === 'pomodoro' && s.completed === 1 && s.duration_seconds >= 15 * 60) a.focusBlocks += 1;
    }
    const reviews = await db.getAllAsync<{ reviewed_at: number }>(
      'SELECT reviewed_at FROM flashcard_reviews WHERE reviewed_at >= ? AND reviewed_at < ?',
      [from, to],
    );
    for (const r of reviews) at(r.reviewed_at).reviews += 1;
    const attempts = await db.getAllAsync<{ submitted_at: number; score: number | null; max_score: number | null; answered: number }>(
      `SELECT a.submitted_at, a.score, a.max_score,
              (SELECT COUNT(*) FROM attempt_answers x WHERE x.attempt_id = a.id AND x.response IS NOT NULL AND x.response <> '') AS answered
         FROM exam_attempts a
        WHERE a.submitted_at IS NOT NULL AND a.submitted_at >= ? AND a.submitted_at < ?
        ORDER BY a.submitted_at`,
      [from, to],
    );
    for (const t of attempts) {
      const a = at(t.submitted_at);
      a.attempts.push({ score: t.score != null && t.max_score ? t.score / t.max_score : null });
      a.questionsAnswered += t.answered;
    }
    return [...days.values()].sort((x, y) => x.day - y.day);
  },

  async lifetimeStats(db: SqlDatabase, days: readonly DayActivity[]): Promise<LifetimeStats> {
    const longest = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(duration_seconds) / 60.0 AS m FROM study_sessions');
    const counts = await db.getFirstAsync<{ notebooks: number; documents: number; cards: number }>(
      `SELECT (SELECT COUNT(*) FROM notebooks) AS notebooks,
              (SELECT COUNT(*) FROM documents) AS documents,
              (SELECT COUNT(*) FROM flashcards) AS cards`,
    );
    let best: number | null = null;
    for (const d of days) for (const a of d.attempts) if (a.score != null) best = Math.max(best ?? 0, a.score);
    return {
      studyMinutes: Math.floor(days.reduce((s, d) => s + d.studyMinutes, 0)),
      studyDays: days.filter((d) => d.studyMinutes >= 10).length,
      longestSessionMinutes: longest?.m ?? 0,
      reviews: days.reduce((s, d) => s + d.reviews, 0),
      attempts: days.reduce((s, d) => s + d.attempts.length, 0),
      bestScore: best,
      notebooks: counts?.notebooks ?? 0,
      libraryItems: (counts?.notebooks ?? 0) + (counts?.documents ?? 0),
      cardsCreated: counts?.cards ?? 0,
    };
  },

  /** Study hours per course, most studied first. */
  async subjects(db: SqlDatabase): Promise<{ id: string; name: string; color: string; minutes: number }[]> {
    return db.getAllAsync(
      `SELECT c.id, c.name, c.color, SUM(s.duration_seconds) / 60.0 AS minutes
         FROM study_sessions s JOIN courses c ON c.id = s.course_id
        GROUP BY c.id ORDER BY minutes DESC`,
    );
  },

  async balance(db: SqlDatabase): Promise<number> {
    const row = await db.getFirstAsync<{ b: number | null }>('SELECT SUM(delta) AS b FROM wallet_ledger');
    return row?.b ?? 0;
  },

  async unlocked(db: SqlDatabase): Promise<Map<string, number>> {
    const rows = await db.getAllAsync<{ id: string; unlocked_at: number }>('SELECT id, unlocked_at FROM achievement_unlocks');
    return new Map(rows.map((r) => [r.id, r.unlocked_at]));
  },

  async inventory(db: SqlDatabase): Promise<Set<string>> {
    const rows = await db.getAllAsync<{ item_id: string }>('SELECT item_id FROM inventory');
    const owned = new Set(rows.map((r) => r.item_id));
    owned.add(DEFAULT_BANNER);
    owned.add(DEFAULT_FRAME);
    return owned;
  },

  async profile(db: SqlDatabase): Promise<ProfilePrefs> {
    const stored = await settingsRepo.getRaw<Partial<ProfilePrefs>>(db, PROFILE_KEY);
    return { ...DEFAULT_PROFILE, ...(stored ?? {}) };
  },

  async setProfile(db: SqlDatabase, patch: Partial<ProfilePrefs>): Promise<void> {
    const owned = await progressRepo.inventory(db);
    if (patch.banner && !owned.has(patch.banner)) throw new Error('That banner has not been unlocked yet.');
    if (patch.frame && !owned.has(patch.frame)) throw new Error('That frame has not been unlocked yet.');
    const current = await progressRepo.profile(db);
    await settingsRepo.setRaw(db, PROFILE_KEY, { ...current, ...patch });
  },

  async purchase(db: SqlDatabase, itemId: string, now = Date.now()): Promise<void> {
    const item = shopItem(itemId);
    if (!item) throw new Error('Unknown item.');
    await db.transaction(async () => {
      const owned = await progressRepo.inventory(db);
      if (owned.has(itemId)) throw new Error('You already have this.');
      const balance = await progressRepo.balance(db);
      if (balance < item.price) throw new Error(`Needs ${item.price} Facets; you have ${balance}.`);
      await db.runAsync('INSERT INTO inventory (item_id, acquired_at) VALUES (?, ?)', [itemId, now]);
      await db.runAsync(
        "INSERT INTO wallet_ledger (id, delta, reason, ref, created_at) VALUES (?, ?, 'purchase', ?, ?)",
        [createId(now), -item.price, itemId, now],
      );
    });
  },

  /** Creates today's and this week's suggested quests if they do not exist yet. */
  async ensureQuests(
    db: SqlDatabase,
    now: number,
    opts: { weekStartsOn: 0 | 1; dailyGoalMinutes: number; weeklyGoalMinutes: number },
  ): Promise<void> {
    const dayStart = startOfDay(now);
    const weekStart = startOfWeek(now, opts.weekStartsOn);
    const existing = await db.getAllAsync<{ period: QuestPeriod; period_start: number }>(
      'SELECT period, period_start FROM quests WHERE (period = ? AND period_start = ?) OR (period = ? AND period_start = ?)',
      ['daily', dayStart, 'weekly', weekStart],
    );
    const has = (p: QuestPeriod) => existing.some((e) => e.period === p);
    if (has('daily') && has('weekly')) return;

    const counts = await db.getFirstAsync<{ cards: number; questions: number }>(
      'SELECT (SELECT COUNT(*) FROM flashcards) AS cards, (SELECT COUNT(*) FROM questions) AS questions',
    );
    const recent = await progressRepo.activity(db, addDays(dayStart, -7), dayStart);
    const active = recent.filter((d) => d.studyMinutes > 0);
    const ctx = {
      dailyGoalMinutes: opts.dailyGoalMinutes,
      weeklyGoalMinutes: opts.weeklyGoalMinutes,
      cardCount: counts?.cards ?? 0,
      questionCount: counts?.questions ?? 0,
      recentDailyMinutes: active.length ? active.reduce((s, d) => s + d.studyMinutes, 0) / active.length : 0,
    };
    await db.transaction(async () => {
      for (const [period, start] of [['daily', dayStart], ['weekly', weekStart]] as const) {
        if (has(period)) continue;
        for (const q of suggestQuests(period, ctx)) {
          await db.runAsync(
            `INSERT OR IGNORE INTO quests (id, period, period_start, kind, target, suggested, reward, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
            [createId(now), period, start, q.kind, q.target, q.target, QUEST_TEMPLATES[q.kind].reward, now],
          );
        }
      }
    });
  },

  /** Current daily and weekly quests with live progress. */
  async currentQuests(db: SqlDatabase, now: number, weekStartsOn: 0 | 1): Promise<Quest[]> {
    const dayStart = startOfDay(now);
    const weekStart = startOfWeek(now, weekStartsOn);
    const rows = await db.getAllAsync<QuestRow>(
      `SELECT * FROM quests WHERE (period = 'daily' AND period_start = ?) OR (period = 'weekly' AND period_start = ?)
       ORDER BY period, created_at`,
      [dayStart, weekStart],
    );
    const week = await progressRepo.activity(db, weekStart, addDays(weekStart, 7));
    return rows.map((r) => {
      const days = r.period === 'daily' ? week.filter((d) => d.day === dayStart) : week;
      return {
        id: r.id,
        period: r.period,
        periodStart: r.period_start,
        kind: r.kind,
        target: r.target,
        suggested: r.suggested,
        reward: r.reward,
        status: r.status,
        completedAt: r.completed_at,
        progress: questProgress(r.kind, days),
      };
    });
  },

  async setQuestTarget(db: SqlDatabase, id: string, target: number): Promise<void> {
    const row = await db.getFirstAsync<QuestRow>('SELECT * FROM quests WHERE id = ?', [id]);
    if (!row) throw new Error('Quest not found.');
    if (row.status !== 'active') throw new Error('Only open quests can be changed.');
    const t = clampTarget(row.kind, target);
    await db.runAsync('UPDATE quests SET target = ?, reward = ? WHERE id = ?', [t, rewardFor(row.kind, t, row.suggested), id]);
  },

  async dismissQuest(db: SqlDatabase, id: string): Promise<void> {
    await db.runAsync("UPDATE quests SET status = 'dismissed' WHERE id = ? AND status = 'active'", [id]);
  },

  async restoreQuest(db: SqlDatabase, id: string): Promise<void> {
    await db.runAsync("UPDATE quests SET status = 'active' WHERE id = ? AND status = 'dismissed'", [id]);
  },

  /**
   * Completes quests whose progress reached the target and unlocks earned
   * achievements, crediting Facets once per quest/achievement (the ledger's
   * unique key makes this safe to call repeatedly). Returns what was new.
   */
  async sync(
    db: SqlDatabase,
    now: number,
    opts: { weekStartsOn: 0 | 1; dailyGoalMinutes: number; weeklyGoalMinutes: number },
  ): Promise<{ quests: Quest[]; achievements: string[] }> {
    await progressRepo.ensureQuests(db, now, opts);
    const quests = await progressRepo.currentQuests(db, now, opts.weekStartsOn);
    const finished = quests.filter((q) => q.status === 'active' && q.progress >= q.target);
    const days = await progressRepo.activity(db);
    const stats = await progressRepo.lifetimeStats(db, days);
    const unlocked = await progressRepo.unlocked(db);
    const earned = ACHIEVEMENTS.filter((a) => !unlocked.has(a.id) && a.test(stats));
    if (finished.length || earned.length) {
      await db.transaction(async () => {
        for (const q of finished) {
          await db.runAsync("UPDATE quests SET status = 'completed', completed_at = ? WHERE id = ?", [now, q.id]);
          await db.runAsync(
            "INSERT OR IGNORE INTO wallet_ledger (id, delta, reason, ref, created_at) VALUES (?, ?, 'quest', ?, ?)",
            [createId(now), q.reward, q.id, now],
          );
        }
        for (const a of earned) {
          await db.runAsync('INSERT OR IGNORE INTO achievement_unlocks (id, unlocked_at) VALUES (?, ?)', [a.id, now]);
          await db.runAsync(
            "INSERT OR IGNORE INTO wallet_ledger (id, delta, reason, ref, created_at) VALUES (?, ?, 'achievement', ?, ?)",
            [createId(now), a.reward, a.id, now],
          );
        }
      });
    }
    return { quests: finished.map((q) => ({ ...q, status: 'completed' })), achievements: earned.map((a) => a.id) };
  },
};
