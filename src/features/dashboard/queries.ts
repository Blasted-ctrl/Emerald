import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { examsRepo } from '@/database/repositories/exams';
import { libraryRepo } from '@/database/repositories/library';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import { addDays, atMinutes, startOfDay, startOfWeek } from '@/utils/date';

export type AgendaItem = {
  key: string;
  kind: 'class' | 'exam' | 'deadline';
  /** Start instant used for ordering and the time column. */
  at: number;
  endAt: number | null;
  title: string;
  detail: string;
  courseId: string;
  courseColor: string;
  done?: boolean;
};

/**
 * Everything the dashboard shows, read in one pass. Every number comes from
 * stored records; nothing is estimated or invented.
 */
export async function loadDashboard(weekStartsOn: 0 | 1, now = Date.now()) {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const weekStart = startOfWeek(now, weekStartsOn);
  const weekEnd = addDays(weekStart, 7);

  const [meetings, dueToday, examsToday, upcomingExams, openAssignments, weekSeconds, progress, recent, cardsDue, courses, recentSessions, dueThisWeek] =
    await Promise.all([
      coursesRepo.listAllActiveMeetings(db()),
      assignmentsRepo.listDueBetween(db(), today, tomorrow),
      examsRepo.listBetween(db(), today, tomorrow),
      examsRepo.listBetween(db(), now, addDays(today, 45)),
      assignmentsRepo.listOpen(db(), { limit: 8 }),
      studySessionsRepo.secondsPerDay(db(), weekStart, 7),
      assignmentsRepo.progressByCourse(db()),
      libraryRepo.recentlyOpened(db(), 5),
      libraryRepo.flashcardsDue(db(), now),
      coursesRepo.list(db()),
      studySessionsRepo.recent(db(), 10),
      assignmentsRepo.listDueBetween(db(), now, weekEnd),
    ]);

  const weekday = new Date(now).getDay();
  const agenda: AgendaItem[] = [
    ...meetings
      .filter((m) => m.weekday === weekday)
      .map<AgendaItem>((m) => ({
        key: `m-${m.id}`,
        kind: 'class',
        at: atMinutes(today, m.startMinute),
        endAt: atMinutes(today, m.endMinute),
        title: m.course.name,
        detail: [m.kind[0]!.toUpperCase() + m.kind.slice(1), m.location].filter(Boolean).join('  ·  '),
        courseId: m.courseId,
        courseColor: m.course.color,
      })),
    ...examsToday.map<AgendaItem>((e) => ({
      key: `e-${e.id}`,
      kind: 'exam',
      at: e.startsAt,
      endAt: e.durationMinutes ? e.startsAt + e.durationMinutes * 60_000 : null,
      title: e.title,
      detail: [e.course.code || e.course.name, e.location].filter(Boolean).join('  ·  '),
      courseId: e.courseId,
      courseColor: e.course.color,
    })),
    ...dueToday.map<AgendaItem>((a) => ({
      key: `a-${a.id}`,
      kind: 'deadline',
      at: a.dueAt!,
      endAt: null,
      title: a.title,
      detail: `Due  ·  ${a.course.code || a.course.name}`,
      courseId: a.courseId,
      courseColor: a.course.color,
      done: a.status === 'done',
    })),
  ].sort((a, b) => a.at - b.at);

  const todayIndex = Math.round((today - weekStart) / 86_400_000);
  const lastSession = recentSessions.find((s) => s.courseId);

  return {
    now,
    agenda,
    upcomingExams: upcomingExams.slice(0, 5),
    openAssignments,
    weekStart,
    weekSeconds,
    todaySeconds: weekSeconds[Math.min(6, Math.max(0, todayIndex))] ?? 0,
    progress: progress.filter((p) => p.total > 0),
    recent,
    cardsDue,
    courseCount: courses.length,
    courses,
    lastSession: lastSession ?? null,
    dueThisWeekCount: dueThisWeek.filter((a) => a.status !== 'done').length,
  };
}

export type DashboardData = Awaited<ReturnType<typeof loadDashboard>>;
