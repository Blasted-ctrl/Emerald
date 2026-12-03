import type { ObservationKind, ObservationSuggestion } from '@/database/repositories/observations';
import type { SqlDatabase } from '@/database/types';
import type { ErrorType } from '@/features/knowledge/model/types';
import { DAY_MS } from '@/utils/date';

/**
 * Suggestions read from the student's own records. Each comes from one
 * counted pattern with a fixed threshold, carries the numbers it was read
 * from, and is only used once the student keeps it.
 */

export const WINDOW_DAYS = 90;
export const MIN_CONCEPT_ATTEMPTS = 4;
export const STRONG_SHARE = 0.85;
export const HARD_SHARE = 0.5;
export const MIN_REPEATED_ERRORS = 3;
export const MIN_HINT_ITEMS = 10;
export const HINT_SHARE = 0.5;
export const MIN_CONFIDENT = 8;
export const MIN_STUDY_HOURS = 5;
export const TIME_SHARE = 0.5;

export type ConceptStat = {
  id: string;
  name: string;
  courseId: string | null;
  attempts: number;
  meanOutcome: number;
};
export type ErrorStat = { type: ErrorType; count: number };
export type TimeBucket = 'morning' | 'afternoon' | 'evening' | 'night';

export type ObservationStats = {
  concepts: ConceptStat[];
  errors: ErrorStat[];
  evidence: {
    total: number;
    withHints: number;
    confident: number;
    confidentWrong: number;
    unsure: number;
    unsureRight: number;
  };
  studySeconds: Record<TimeBucket, number>;
};

const ERROR_STATEMENTS: Partial<Record<ErrorType, { kind: ObservationKind; text: string }>> = {
  notation: { kind: 'habit', text: 'Notation slips come up again and again' },
  prerequisite: { kind: 'difficulty', text: 'Gaps in earlier material cause repeated mistakes' },
  concept: { kind: 'misconception', text: 'Some conceptual misunderstandings keep returning' },
  strategy: { kind: 'difficulty', text: 'Choosing a method is often where problems go wrong' },
  algebra: { kind: 'habit', text: 'Algebra slips keep costing marks' },
  arithmetic: { kind: 'habit', text: 'Arithmetic slips keep costing marks' },
  interpretation: {
    kind: 'misconception',
    text: 'Misreading what a question asks is a recurring problem',
  },
  identity: {
    kind: 'misconception',
    text: 'Misremembered rules and identities keep causing mistakes',
  },
  retention: { kind: 'difficulty', text: 'Material learned earlier fades before it is reused' },
};

const TIME_LABELS: Record<TimeBucket, string> = {
  morning: 'morning',
  afternoon: 'afternoon',
  evening: 'evening',
  night: 'late at night',
};

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function inferSuggestions(
  stats: ObservationStats,
  decided: ReadonlySet<string>,
): ObservationSuggestion[] {
  const out: ObservationSuggestion[] = [];
  const add = (s: ObservationSuggestion) => {
    if (!decided.has(s.sourceKey)) out.push(s);
  };

  for (const c of stats.concepts) {
    if (c.attempts < MIN_CONCEPT_ATTEMPTS) continue;
    const detail = `${c.attempts} attempts in the last ${WINDOW_DAYS} days, ${pct(c.meanOutcome)} average outcome`;
    if (c.meanOutcome >= STRONG_SHARE)
      add({
        kind: 'strength',
        statement: `Reliable on ${c.name}`,
        evidence: detail,
        sourceKey: `strength:${c.id}`,
        courseId: c.courseId,
        conceptId: c.id,
      });
    else if (c.meanOutcome <= HARD_SHARE)
      add({
        kind: 'difficulty',
        statement: `Finds ${c.name} hard so far`,
        evidence: detail,
        sourceKey: `difficulty:${c.id}`,
        courseId: c.courseId,
        conceptId: c.id,
      });
  }

  for (const e of stats.errors) {
    const s = ERROR_STATEMENTS[e.type];
    if (!s || e.count < MIN_REPEATED_ERRORS) continue;
    add({
      kind: s.kind,
      statement: s.text,
      evidence: `${e.count} entries of this type in the mistake journal in the last ${WINDOW_DAYS} days`,
      sourceKey: `errors:${e.type}`,
      courseId: null,
      conceptId: null,
    });
  }

  const ev = stats.evidence;
  if (ev.total >= MIN_HINT_ITEMS && ev.withHints / ev.total >= HINT_SHARE) {
    add({
      kind: 'habit',
      statement: 'Often reaches for a hint before finishing a problem',
      evidence: `Hints used on ${ev.withHints} of ${ev.total} recorded attempts`,
      sourceKey: 'hints',
      courseId: null,
      conceptId: null,
    });
  }
  if (ev.confident >= MIN_CONFIDENT && ev.confidentWrong / ev.confident >= 0.3) {
    add({
      kind: 'habit',
      statement: 'Sometimes feels sure about answers that turn out wrong',
      evidence: `${ev.confidentWrong} of ${ev.confident} answers rated 4 or 5 for confidence scored under half`,
      sourceKey: 'calibration:over',
      courseId: null,
      conceptId: null,
    });
  }
  if (ev.unsure >= MIN_CONFIDENT && ev.unsureRight / ev.unsure >= 0.5) {
    add({
      kind: 'strength',
      statement: 'Often right even when unsure',
      evidence: `${ev.unsureRight} of ${ev.unsure} answers rated 1 or 2 for confidence scored 80% or more`,
      sourceKey: 'calibration:under',
      courseId: null,
      conceptId: null,
    });
  }

  const total = Object.values(stats.studySeconds).reduce((a, b) => a + b, 0);
  if (total >= MIN_STUDY_HOURS * 3600) {
    const [bucket, secs] = (Object.entries(stats.studySeconds) as [TimeBucket, number][]).sort(
      (a, b) => b[1] - a[1],
    )[0]!;
    if (secs / total >= TIME_SHARE) {
      add({
        kind: 'habit',
        statement: `Studies mostly in the ${TIME_LABELS[bucket]}`,
        evidence: `${pct(secs / total)} of ${Math.round(total / 3600)} hours of timed study in the last ${WINDOW_DAYS} days`,
        sourceKey: `time:${bucket}`,
        courseId: null,
        conceptId: null,
      });
    }
  }
  return out;
}

export function timeBucket(hour: number): TimeBucket {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export async function loadObservationStats(
  db: SqlDatabase,
  now: number,
): Promise<ObservationStats> {
  const since = now - WINDOW_DAYS * DAY_MS;
  const [concepts, errors, evidence, sessions] = await Promise.all([
    db.getAllAsync<{ id: string; name: string; course_id: string | null; n: number; mean: number }>(
      `SELECT k.id, k.name, k.course_id, COUNT(*) AS n, AVG(e.outcome) AS mean
       FROM learning_evidence e JOIN concepts k ON k.id = e.concept_id
       WHERE e.occurred_at >= ? GROUP BY k.id ORDER BY n DESC`,
      [since],
    ),
    db.getAllAsync<{ error_type: ErrorType; n: number }>(
      `SELECT error_type, COUNT(*) AS n FROM mistakes
       WHERE status != 'rejected' AND error_type != 'unclassified' AND occurred_at >= ? GROUP BY error_type`,
      [since],
    ),
    db.getFirstAsync<{
      total: number;
      hints: number;
      confident: number;
      confident_wrong: number;
      unsure: number;
      unsure_right: number;
    }>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(hints_used > 0), 0) AS hints,
              COALESCE(SUM(confidence >= 4), 0) AS confident,
              COALESCE(SUM(confidence >= 4 AND outcome < 0.5), 0) AS confident_wrong,
              COALESCE(SUM(confidence <= 2), 0) AS unsure,
              COALESCE(SUM(confidence <= 2 AND outcome >= 0.8), 0) AS unsure_right
       FROM learning_evidence WHERE occurred_at >= ?`,
      [since],
    ),
    db.getAllAsync<{ started_at: number; duration_seconds: number }>(
      'SELECT started_at, duration_seconds FROM study_sessions WHERE started_at >= ?',
      [since],
    ),
  ]);
  const studySeconds: Record<TimeBucket, number> = {
    morning: 0,
    afternoon: 0,
    evening: 0,
    night: 0,
  };
  for (const s of sessions)
    studySeconds[timeBucket(new Date(s.started_at).getHours())] += s.duration_seconds;
  return {
    concepts: concepts.map((c) => ({
      id: c.id,
      name: c.name,
      courseId: c.course_id,
      attempts: c.n,
      meanOutcome: c.mean,
    })),
    errors: errors.map((e) => ({ type: e.error_type, count: e.n })),
    evidence: {
      total: evidence?.total ?? 0,
      withHints: evidence?.hints ?? 0,
      confident: evidence?.confident ?? 0,
      confidentWrong: evidence?.confident_wrong ?? 0,
      unsure: evidence?.unsure ?? 0,
      unsureRight: evidence?.unsure_right ?? 0,
    },
    studySeconds,
  };
}
