import type { Assignment, Course, CourseMeeting, Exam, ID, SessionKind, Topic } from '@/types/models';
import { isSameDay } from '@/utils/date';

import { isExamKind, timeToMinutes, toTimestamp, type SyllabusAssessmentKind, type SyllabusExtraction } from './schema';

/**
 * Turns an extraction into a review: every item is compared with what the
 * course already has and marked new, already there (duplicate) or changed.
 * Duplicates start unticked, so confirming as-is never creates a copy;
 * changed items start ticked and update the existing record instead of
 * adding a second one. Nothing here writes anything.
 */

export type ReviewStatus = 'new' | 'duplicate' | 'changed';

export const STATUS_LABELS: Record<ReviewStatus, string> = { new: 'New', duplicate: 'Already there', changed: 'Changed' };

export type ReviewItem<T> = { key: string; value: T; status: ReviewStatus; existingId: ID | null; changes: string[]; include: boolean };

export type ReviewAssessment = { title: string; kind: SyllabusAssessmentKind; at: number | null; weightPercent: number | null; notes: string };
export type ReviewMeeting = { weekday: number; startMinute: number; endMinute: number; location: string; kind: SessionKind };

export type CourseSnapshot = {
  course: Course;
  topics: Topic[];
  exams: Exam[];
  assignments: Assignment[];
  meetings: CourseMeeting[];
  /** Names of concepts already linked to the course (for objectives). */
  conceptNames: string[];
};

export type SyllabusReview = {
  /** Existing course to add to, or null for a new course. */
  targetCourseId: ID | null;
  matchReason: string | null;
  /** Fields of the existing course that are empty there and present in the syllabus. */
  courseUpdates: { code?: string; professor?: string };
  topics: ReviewItem<string>[];
  assessments: ReviewItem<ReviewAssessment>[];
  meetings: ReviewItem<ReviewMeeting>[];
  objectives: ReviewItem<string>[];
};

/** Lowercase, no "Week 3:" style prefix, no punctuation, single spaces. */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/^\s*(?:week|lecture|chapter|unit|module|session|topic)\s*\d+\s*[:.)\-–]\s*/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function normalizeCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** The existing course a syllabus belongs to: same code first, then same name. */
export function matchCourse(extracted: SyllabusExtraction['course'], courses: readonly Course[]): { courseId: ID; reason: string } | null {
  const code = normalizeCode(extracted.code);
  if (code) {
    const byCode = courses.find((c) => normalizeCode(c.code) === code);
    if (byCode) return { courseId: byCode.id, reason: `Same course code as ${byCode.name}` };
  }
  const name = normalizeName(extracted.name);
  if (name) {
    const byName = courses.find((c) => normalizeName(c.name) === name);
    if (byName) return { courseId: byName.id, reason: `Same name as ${byName.name}` };
  }
  return null;
}

const pctText = (n: number | null) => (n == null ? 'none' : `${n}%`);
const dayText = (t: number | null) => (t == null ? 'no date' : new Date(t).toDateString());

function titlesMatch(a: string, b: string): boolean {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  return x === y;
}

function reviewAssessment(a: ReviewAssessment, key: string, snap: CourseSnapshot | null): ReviewItem<ReviewAssessment> {
  const fresh = { key, value: a, status: 'new' as const, existingId: null, changes: [], include: true };
  if (!snap) return fresh;
  if (isExamKind(a.kind)) {
    const same =
      snap.exams.find((e) => titlesMatch(e.title, a.title)) ??
      (a.at != null ? snap.exams.find((e) => isSameDay(e.startsAt, a.at!) && (normalizeName(e.title).includes(normalizeName(a.title)) || normalizeName(a.title).includes(normalizeName(e.title)))) : undefined);
    if (!same) return fresh;
    const changes: string[] = [];
    if (a.at != null && !isSameDay(same.startsAt, a.at)) changes.push(`Date: ${dayText(same.startsAt)} → ${dayText(a.at)}`);
    if (a.weightPercent != null && same.weightPercent !== a.weightPercent) changes.push(`Weight: ${pctText(same.weightPercent)} → ${pctText(a.weightPercent)}`);
    return { key, value: a, status: changes.length ? 'changed' : 'duplicate', existingId: same.id, changes, include: changes.length > 0 };
  }
  const same = snap.assignments.find((x) => titlesMatch(x.title, a.title));
  if (!same) return fresh;
  const changes: string[] = [];
  if (a.at != null && (same.dueAt == null || !isSameDay(same.dueAt, a.at))) changes.push(`Due: ${dayText(same.dueAt)} → ${dayText(a.at)}`);
  return { key, value: a, status: changes.length ? 'changed' : 'duplicate', existingId: same.id, changes, include: changes.length > 0 };
}

export function buildReview(extraction: SyllabusExtraction, snap: CourseSnapshot | null, matchReason: string | null = null): SyllabusReview {
  const courseUpdates: SyllabusReview['courseUpdates'] = {};
  if (snap) {
    if (!snap.course.code.trim() && extraction.course.code) courseUpdates.code = extraction.course.code;
    if (!snap.course.professor.trim() && extraction.course.professor) courseUpdates.professor = extraction.course.professor;
  }
  const existingTopics = new Map((snap?.topics ?? []).map((t) => [normalizeName(t.name), t.id]));
  const topics = extraction.topics.map((t, i): ReviewItem<string> => {
    const id = existingTopics.get(normalizeName(t.name)) ?? null;
    return { key: `t${i}`, value: t.name, status: id ? 'duplicate' : 'new', existingId: id, changes: [], include: !id };
  });

  const assessments = extraction.assessments.map((a, i) =>
    reviewAssessment({ title: a.title, kind: a.kind, at: toTimestamp(a.date, a.time, a.kind), weightPercent: a.weightPercent, notes: a.notes }, `a${i}`, snap),
  );

  const meetings = extraction.meetings.map((m, i): ReviewItem<ReviewMeeting> => {
    const value = { weekday: m.weekday, startMinute: timeToMinutes(m.start), endMinute: timeToMinutes(m.end), location: m.location, kind: m.kind };
    const same = snap?.meetings.find((x) => x.weekday === value.weekday && x.startMinute === value.startMinute);
    return { key: `m${i}`, value, status: same ? 'duplicate' : 'new', existingId: same?.id ?? null, changes: [], include: !same };
  });

  const conceptNames = new Set((snap?.conceptNames ?? []).map(normalizeName));
  const objectives = extraction.objectives.map((o, i): ReviewItem<string> => {
    const dup = conceptNames.has(normalizeName(o));
    // Objectives are opt-in: they become concepts the learner model tracks.
    return { key: `o${i}`, value: o, status: dup ? 'duplicate' : 'new', existingId: null, changes: [], include: false };
  });

  return { targetCourseId: snap?.course.id ?? null, matchReason, courseUpdates, topics, assessments, meetings, objectives };
}

// ---- Confirmed plan -------------------------------------------------------------

export type ApplyPlan = {
  course:
    | { mode: 'existing'; courseId: ID; updates: { code?: string; professor?: string } }
    | { mode: 'new'; name: string; code: string; professor: string; color: string; icon: Course['icon'] };
  topics: string[];
  /** Also create a concept for each new topic so the learner model tracks it. */
  topicConcepts: boolean;
  newExams: { title: string; startsAt: number; weightPercent: number | null; notes: string }[];
  examUpdates: { id: ID; startsAt: number | null; weightPercent: number | null }[];
  newAssignments: { title: string; dueAt: number | null; notes: string }[];
  assignmentUpdates: { id: ID; dueAt: number }[];
  meetings: ReviewMeeting[];
  objectives: string[];
  /** Added to every created or updated exam as requirements from the syllabus. */
  requirements: string[];
};

export type PlanCounts = { create: number; update: number; skip: number };

/** Problems that block confirming, one per item. */
export function reviewProblems(review: SyllabusReview, newCourseName: string | null): string[] {
  const out: string[] = [];
  if (!review.targetCourseId && !newCourseName?.trim()) out.push('Give the new course a name, or choose an existing course');
  for (const a of review.assessments) {
    if (!a.include) continue;
    if (!a.value.title.trim()) out.push('An assessment has no title');
    else if (isExamKind(a.value.kind) && a.value.at == null) out.push(`${a.value.title}: an exam needs a date`);
    else if (a.value.weightPercent != null && !(a.value.weightPercent >= 0 && a.value.weightPercent <= 100)) out.push(`${a.value.title}: weight must be 0 to 100%`);
  }
  for (const t of review.topics) if (t.include && !t.value.trim()) out.push('A topic has no name');
  for (const m of review.meetings) if (m.include && m.value.endMinute <= m.value.startMinute) out.push('A class time ends before it starts');
  return out;
}

export function planFromReview(
  review: SyllabusReview,
  opts: {
    newCourse: { name: string; code: string; professor: string; color: string; icon: Course['icon'] } | null;
    applyCourseUpdates: boolean;
    topicConcepts: boolean;
    requirements: string[];
  },
): { plan: ApplyPlan; counts: PlanCounts } {
  const counts: PlanCounts = { create: 0, update: 0, skip: 0 };
  const take = <T,>(items: ReviewItem<T>[]) => {
    const chosen = items.filter((i) => i.include);
    counts.skip += items.length - chosen.length;
    return chosen;
  };
  const course: ApplyPlan['course'] = review.targetCourseId
    ? { mode: 'existing', courseId: review.targetCourseId, updates: opts.applyCourseUpdates ? review.courseUpdates : {} }
    : { mode: 'new', ...(opts.newCourse ?? { name: '', code: '', professor: '', color: '#10B981', icon: 'book-open' }) };
  if (course.mode === 'new') counts.create++;
  else if (Object.keys(course.updates).length) counts.update++;

  const topics = take(review.topics)
    .filter((t) => !t.existingId)
    .map((t) => t.value.trim());
  counts.create += topics.length;

  const plan: ApplyPlan = {
    course,
    topics,
    topicConcepts: opts.topicConcepts,
    newExams: [],
    examUpdates: [],
    newAssignments: [],
    assignmentUpdates: [],
    meetings: take(review.meetings)
      .filter((m) => !m.existingId)
      .map((m) => m.value),
    objectives: take(review.objectives).map((o) => o.value.trim()),
    requirements: opts.requirements.map((r) => r.trim()).filter(Boolean),
  };
  counts.create += plan.meetings.length + plan.objectives.length;

  for (const a of take(review.assessments)) {
    const v = a.value;
    if (isExamKind(v.kind)) {
      if (a.existingId) {
        plan.examUpdates.push({ id: a.existingId, startsAt: v.at, weightPercent: v.weightPercent });
        counts.update++;
      } else if (v.at != null) {
        plan.newExams.push({ title: v.title.trim(), startsAt: v.at, weightPercent: v.weightPercent, notes: v.notes });
        counts.create++;
      }
    } else if (a.existingId) {
      if (v.at != null) {
        plan.assignmentUpdates.push({ id: a.existingId, dueAt: v.at });
        counts.update++;
      }
    } else {
      const notes = [v.weightPercent != null ? `Worth ${v.weightPercent}% of the grade.` : '', v.notes].filter(Boolean).join(' ');
      plan.newAssignments.push({ title: v.title.trim(), dueAt: v.at, notes });
      counts.create++;
    }
  }
  return { plan, counts };
}
