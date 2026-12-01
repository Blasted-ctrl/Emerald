import { db } from '@/database/client';
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { examsRepo, type ExamWithCourse } from '@/database/repositories/exams';
import { semestersRepo } from '@/database/repositories/semesters';
import type { Course } from '@/types/models';
import { addDays } from '@/utils/date';

export type CourseSummary = Course & {
  semesterName: string | null;
  openAssignments: number;
  doneAssignments: number;
  totalAssignments: number;
  nextExam: ExamWithCourse | null;
};

export async function loadCourseSummaries(): Promise<CourseSummary[]> {
  const now = Date.now();
  const [courses, progress, exams, semesters] = await Promise.all([
    coursesRepo.list(db(), { includeArchived: true }),
    assignmentsRepo.progressByCourse(db()),
    examsRepo.listBetween(db(), now, addDays(now, 365)),
    semestersRepo.list(db()),
  ]);
  const progressById = new Map(progress.map((p) => [p.courseId, p]));
  const semesterById = new Map(semesters.map((s) => [s.id, s.name]));
  return courses.map((c) => {
    const p = progressById.get(c.id);
    return {
      ...c,
      semesterName: c.semesterId ? semesterById.get(c.semesterId) ?? null : null,
      doneAssignments: p?.done ?? 0,
      totalAssignments: p?.total ?? 0,
      openAssignments: (p?.total ?? 0) - (p?.done ?? 0),
      nextExam: exams.find((e) => e.courseId === c.id) ?? null,
    };
  });
}
