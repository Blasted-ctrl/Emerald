import type { SqlDatabase } from '../types';

export type ChallengeDifficulty = 'easy' | 'medium' | 'hard';

export type ChallengeResult = {
  day: string;
  difficulty: ChallengeDifficulty;
  score: number;
  items: number;
  durationMs: number | null;
  completedAt: number;
};

type Row = { day: string; difficulty: string; score: number; items: number; duration_ms: number | null; completed_at: number };

const map = (r: Row): ChallengeResult => ({
  day: r.day,
  difficulty: r.difficulty as ChallengeDifficulty,
  score: r.score,
  items: r.items,
  durationMs: r.duration_ms,
  completedAt: r.completed_at,
});

export const challengesRepo = {
  /** Keeps the best score for a day and difficulty when it is played again. */
  async record(db: SqlDatabase, r: Omit<ChallengeResult, 'completedAt'>, now = Date.now()): Promise<void> {
    if (!(r.score >= 0 && r.score <= 1) || r.items < 1) throw new Error('Invalid challenge result');
    await db.runAsync(
      `INSERT INTO daily_challenges (day, difficulty, score, items, duration_ms, completed_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(day, difficulty) DO UPDATE SET
         score = MAX(score, excluded.score),
         duration_ms = CASE WHEN excluded.score > score THEN excluded.duration_ms ELSE duration_ms END,
         completed_at = CASE WHEN excluded.score > score THEN excluded.completed_at ELSE completed_at END`,
      [r.day, r.difficulty, r.score, r.items, r.durationMs, now],
    );
  },

  /** Results for days from `fromDay` to `toDay` inclusive ("YYYY-MM-DD" sorts as text). */
  async between(db: SqlDatabase, fromDay: string, toDay: string): Promise<ChallengeResult[]> {
    const rows = await db.getAllAsync<Row>('SELECT * FROM daily_challenges WHERE day >= ? AND day <= ? ORDER BY day, difficulty', [fromDay, toDay]);
    return rows.map(map);
  },

  async total(db: SqlDatabase): Promise<number> {
    return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM daily_challenges'))?.n ?? 0;
  },
};
