import { analyticsRepo, type CourseTime, type WorkloadItem } from '@/database/repositories/analytics';
import type { WeakTopic } from '@/database/repositories/practice';
import type { SqlDatabase } from '@/database/types';
import type { ID } from '@/types/models';
import { addDays } from '@/utils/date';

import {
  activeDayCount,
  buildBuckets,
  computeStreaks,
  goalDays,
  heatmapColumns,
  heatmapStart,
  HEATMAP_WEEKS,
  MIN_TOPIC_ANSWERS,
  periodDelta,
  rankShares,
  recallRate,
  resolvePeriod,
  scoreSummary,
  splitTopics,
  sumFirst,
  sumIntoBuckets,
  weeklyGoalStatus,
  workloadWeeks,
  type Period,
} from './metrics';

export type AnalyticsParams = {
  period: Period;
  courseId: ID | null;
  weekStartsOn: 0 | 1;
  dailyGoalMinutes: number;
  weeklyGoalMinutes: number;
  currentSemesterId: ID | null;
};

/** Recent attempts plotted in the score trend. */
export const TREND_ATTEMPTS = 12;

/**
 * Everything the Analytics screen shows, read in one pass and derived with
 * the pure helpers in `metrics.ts`. Takes the database so tests can run it
 * against an in-memory SQLite.
 */
export async function loadAnalytics(db: SqlDatabase, p: AnalyticsParams, now = Date.now()) {
  const filter = { courseId: p.courseId };
  const [semester, firstActivity] = await Promise.all([
    p.period === 'term' ? analyticsRepo.semesterFor(db, now, p.currentSemesterId) : Promise.resolve(null),
    p.period === 'all' ? analyticsRepo.firstActivity(db, filter) : Promise.resolve(null),
  ]);
  const window = resolvePeriod(p.period, now, { weekStartsOn: p.weekStartsOn, semester, firstActivity });
  const gridFrom = heatmapStart(now, p.weekStartsOn);
  // The heatmap grid ends with the current week, which can run past today.
  const gridRange = { from: gridFrom, to: addDays(gridFrom, HEATMAP_WEEKS * 7) };

  const [daily, previousDaily, courseTimes, activeDays, gridDaily, flashcards, practice, topics, workload] = await Promise.all([
    analyticsRepo.dailySeconds(db, window.range, filter),
    window.previous ? analyticsRepo.dailySeconds(db, window.previous, filter) : Promise.resolve(null),
    // Per-course ranking always covers every course so shares stay meaningful.
    analyticsRepo.courseSeconds(db, window.range),
    analyticsRepo.activeDays(db, filter),
    analyticsRepo.dailySeconds(db, gridRange, filter),
    analyticsRepo.flashcards(db, window.range, filter),
    analyticsRepo.practice(db, window.range, filter),
    analyticsRepo.topics(db, window.range, { ...filter, minAnswers: MIN_TOPIC_ANSWERS }),
    analyticsRepo.workload(db, now, filter),
  ]);

  const dailyGoal = p.dailyGoalMinutes * 60;
  const weeklyGoal = p.weeklyGoalMinutes * 60;
  const total = sumFirst(daily);
  const previousTotal = previousDaily ? sumFirst(previousDaily) : null;
  const buckets = buildBuckets(window.range, window.bucket, p.weekStartsOn);
  const bucketSeconds = sumIntoBuckets(daily, window.range.from, buckets);

  const ranked = rankShares<CourseTime>(courseTimes);
  const scores = scoreSummary(practice.attempts);
  const topicSplit = splitTopics<WeakTopic>(topics);

  return {
    now,
    window,
    semester,
    study: {
      total,
      daily,
      delta: periodDelta(total, previousTotal),
      buckets: buckets.map((b, i) => ({ ...b, seconds: bucketSeconds[i] ?? 0 })),
      dailyGoalSeconds: dailyGoal,
      goalDays: goalDays(daily, dailyGoal, window.elapsedDays),
      weeklyGoal: weeklyGoalStatus(daily, window.range, now, p.weekStartsOn, weeklyGoal),
    },
    courses: { total: ranked.reduce((a, b) => a + b.seconds, 0), items: ranked },
    consistency: {
      ...computeStreaks(activeDays, now),
      activeDays: activeDayCount(daily, window.elapsedDays),
      elapsedDays: window.elapsedDays,
      everStudied: activeDays.length > 0,
      heatmap: heatmapColumns(gridDaily, now, p.weekStartsOn, dailyGoal),
    },
    flashcards: {
      ...flashcards,
      recall: recallRate(flashcards.maturePassed, flashcards.matureReviews),
      totalCards:
        flashcards.stages.fresh + flashcards.stages.learning + flashcards.stages.young + flashcards.stages.mastered,
    },
    practice: {
      attempts: practice.attempts.length,
      awaitingGrading: practice.awaitingGrading,
      average: scores.average,
      best: scores.best,
      trend: practice.attempts.slice(-TREND_ATTEMPTS).map((a) => ({
        id: a.id,
        at: a.submittedAt,
        title: a.examTitle,
        ratio: Math.min(1, Math.max(0, a.score / a.maxScore)),
      })),
      strong: topicSplit.strong,
      weak: topicSplit.weak,
      /** Topics with enough graded answers to judge. */
      eligibleTopics: topics,
    },
    workload: {
      weeks: workloadWeeks(
        workload.assignments.map((a) => a.at),
        workload.exams.map((e) => e.at),
        now,
        p.weekStartsOn,
      ),
      assignments: workload.assignments,
      exams: workload.exams,
      overdue: workload.overdue,
      undated: workload.undated,
    },
  };
}

export type AnalyticsData = Awaited<ReturnType<typeof loadAnalytics>>;
export type { WorkloadItem };
