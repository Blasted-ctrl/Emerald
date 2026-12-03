import { parseExtraction, type SyllabusExtraction } from '@/features/syllabus/schema';
import type { ApplyPlan, CourseSnapshot } from '@/features/syllabus/review';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';
import { assignmentsRepo } from './assignments';
import { coursesRepo, validateCourseInput, validateMeeting } from './courses';
import { examPlansRepo } from './examPlans';
import { examsRepo, validateExam } from './exams';

/**
 * Applies a confirmed syllabus review in one transaction and keeps a record
 * of the import. Only what the student ticked arrives here (see
 * features/syllabus/review); duplicates are filtered there and re-checked
 * here, so applying the same plan twice does not create copies.
 */

export type SyllabusImportRecord = {
  id: ID;
  courseId: ID | null;
  sourceKind: 'document' | 'text' | 'manual';
  documentId: ID | null;
  extraction: SyllabusExtraction;
  createdAt: number;
};

export type ApplyResult = { courseId: ID; created: number; updated: number; examIds: ID[] };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const syllabusRepo = {
  async snapshot(db: SqlDatabase, courseId: ID): Promise<CourseSnapshot | null> {
    const course = await coursesRepo.get(db, courseId);
    if (!course) return null;
    const [topics, exams, assignments, meetings, concepts] = await Promise.all([
      coursesRepo.listTopics(db, courseId),
      examsRepo.listForCourse(db, courseId),
      assignmentsRepo.listForCourse(db, courseId),
      coursesRepo.listMeetings(db, courseId),
      db.getAllAsync<{ name: string }>('SELECT name FROM concepts WHERE course_id = ?', [courseId]),
    ]);
    return { course, topics, exams, assignments, meetings, conceptNames: concepts.map((c) => c.name) };
  },

  async latestForCourse(db: SqlDatabase, courseId: ID): Promise<SyllabusImportRecord | null> {
    const r = await db.getFirstAsync<{ id: string; course_id: string | null; source_kind: string; document_id: string | null; extracted: string; created_at: number }>(
      'SELECT * FROM syllabus_imports WHERE course_id = ? ORDER BY created_at DESC, id DESC LIMIT 1',
      [courseId],
    );
    if (!r) return null;
    let raw: unknown = null;
    try {
      raw = JSON.parse(r.extracted);
    } catch {
      raw = null;
    }
    return {
      id: r.id,
      courseId: r.course_id,
      sourceKind: r.source_kind === 'document' || r.source_kind === 'text' ? r.source_kind : 'manual',
      documentId: r.document_id,
      extraction: parseExtraction(raw).extraction,
      createdAt: r.created_at,
    };
  },

  async apply(
    db: SqlDatabase,
    plan: ApplyPlan,
    record: { sourceKind: 'document' | 'text' | 'manual'; documentId: ID | null; extraction: SyllabusExtraction },
    now = Date.now(),
  ): Promise<ApplyResult> {
    // Validate everything before writing anything.
    if (plan.course.mode === 'new') {
      const problem = validateCourseInput({ ...plan.course, semesterId: null });
      if (problem) throw new Error(problem);
    } else if (!(await coursesRepo.get(db, plan.course.courseId))) {
      throw new Error('That course no longer exists');
    }
    for (const e of plan.newExams) {
      const problem = validateExam({ courseId: 'x', title: e.title, startsAt: e.startsAt, weightPercent: e.weightPercent });
      if (problem) throw new Error(`${e.title || 'An exam'}: ${problem}`);
    }
    for (const a of plan.newAssignments) if (!a.title.trim()) throw new Error('An assignment has no title');
    for (const m of plan.meetings) {
      const problem = validateMeeting({ ...m, location: m.location });
      if (problem) throw new Error(problem);
    }

    let courseId = plan.course.mode === 'existing' ? plan.course.courseId : createId(now);
    let created = 0;
    let updated = 0;
    const examIds: ID[] = [];
    let seq = 0;
    const id = () => createId(now + seq++);

    await db.transaction(async () => {
      if (plan.course.mode === 'new') {
        const max = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM courses');
        courseId = id();
        await db.runAsync(
          `INSERT INTO courses (id, semester_id, name, code, professor, color, icon, sort_order, created_at, updated_at)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [courseId, plan.course.name.trim(), plan.course.code.trim(), plan.course.professor.trim(), plan.course.color, plan.course.icon, (max?.m ?? -1) + 1, now, now],
        );
        created++;
      } else {
        const u = plan.course.updates;
        if (u.code != null || u.professor != null) {
          await db.runAsync(
            `UPDATE courses SET code = CASE WHEN trim(code) = '' AND ? IS NOT NULL THEN ? ELSE code END,
               professor = CASE WHEN trim(professor) = '' AND ? IS NOT NULL THEN ? ELSE professor END, updated_at = ? WHERE id = ?`,
            [u.code ?? null, (u.code ?? '').trim(), u.professor ?? null, (u.professor ?? '').trim(), now, courseId],
          );
          updated++;
        }
      }

      // Topics, skipping any whose name already exists in the course.
      const existingTopics = await db.getAllAsync<{ name: string }>('SELECT name FROM topics WHERE course_id = ?', [courseId]);
      const topicNames = new Set(existingTopics.map((t) => norm(t.name)));
      const maxTopic = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM topics WHERE course_id = ?', [courseId]);
      let order = (maxTopic?.m ?? -1) + 1;
      for (const name of plan.topics) {
        const k = norm(name);
        if (!k || topicNames.has(k)) continue;
        topicNames.add(k);
        const topicId = id();
        await db.runAsync('INSERT INTO topics (id, course_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)', [topicId, courseId, name.trim(), order++, now]);
        created++;
        if (plan.topicConcepts) {
          await db.runAsync(
            'INSERT INTO concepts (id, course_id, topic_id, name, description, domain, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [id(), courseId, topicId, name.trim().slice(0, 160), '', '', now, now],
          );
        }
      }

      // Exams: new ones, then date or weight changes to existing ones.
      const existingExams = await db.getAllAsync<{ id: string; title: string; starts_at: number }>('SELECT id, title, starts_at FROM exams WHERE course_id = ?', [courseId]);
      for (const e of plan.newExams) {
        if (existingExams.some((x) => norm(x.title) === norm(e.title) && new Date(x.starts_at).toDateString() === new Date(e.startsAt).toDateString())) continue;
        const examId = id();
        await db.runAsync(
          `INSERT INTO exams (id, course_id, title, starts_at, duration_minutes, location, weight_percent, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, '', ?, ?, ?, ?)`,
          [examId, courseId, e.title.trim(), e.startsAt, e.weightPercent, e.notes.trim(), now, now],
        );
        examIds.push(examId);
        created++;
      }
      for (const u of plan.examUpdates) {
        const r = await db.runAsync(
          'UPDATE exams SET starts_at = COALESCE(?, starts_at), weight_percent = COALESCE(?, weight_percent), updated_at = ? WHERE id = ? AND course_id = ?',
          [u.startsAt, u.weightPercent, now, u.id, courseId],
        );
        if (r.changes) {
          examIds.push(u.id);
          updated++;
        }
      }

      const existingAssignments = await db.getAllAsync<{ title: string }>('SELECT title FROM assignments WHERE course_id = ?', [courseId]);
      const assignmentTitles = new Set(existingAssignments.map((a) => norm(a.title)));
      for (const a of plan.newAssignments) {
        if (assignmentTitles.has(norm(a.title))) continue;
        assignmentTitles.add(norm(a.title));
        await db.runAsync(
          `INSERT INTO assignments (id, course_id, topic_id, title, notes, due_at, status, priority, created_at, updated_at)
           VALUES (?, ?, NULL, ?, ?, ?, 'todo', 1, ?, ?)`,
          [id(), courseId, a.title.trim(), a.notes.trim(), a.dueAt, now, now],
        );
        created++;
      }
      for (const u of plan.assignmentUpdates) {
        const r = await db.runAsync('UPDATE assignments SET due_at = ?, updated_at = ? WHERE id = ? AND course_id = ?', [u.dueAt, now, u.id, courseId]);
        updated += r.changes ? 1 : 0;
      }

      const existingMeetings = await db.getAllAsync<{ weekday: number; start_minute: number }>('SELECT weekday, start_minute FROM course_meetings WHERE course_id = ?', [courseId]);
      for (const m of plan.meetings) {
        if (existingMeetings.some((x) => x.weekday === m.weekday && x.start_minute === m.startMinute)) continue;
        existingMeetings.push({ weekday: m.weekday, start_minute: m.startMinute });
        await db.runAsync(
          'INSERT INTO course_meetings (id, course_id, weekday, start_minute, end_minute, location, kind) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id(), courseId, m.weekday, m.startMinute, m.endMinute, m.location.trim(), m.kind],
        );
        created++;
      }

      // Objectives become concepts of the course, skipping names it already has.
      const concepts = await db.getAllAsync<{ name: string }>('SELECT name FROM concepts WHERE course_id = ?', [courseId]);
      const conceptNames = new Set(concepts.map((c) => norm(c.name)));
      for (const o of plan.objectives) {
        const name = o.trim().slice(0, 160);
        if (!name || conceptNames.has(norm(name))) continue;
        conceptNames.add(norm(name));
        await db.runAsync(
          'INSERT INTO concepts (id, course_id, topic_id, name, description, domain, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)',
          [id(), courseId, name, o.trim().length > 160 ? o.trim() : 'Learning objective from the syllabus', '', now, now],
        );
        created++;
      }

      if (plan.requirements.length) {
        for (const examId of examIds) {
          await examPlansRepo.addRequirements(db, examId, plan.requirements.map((text) => ({ text, source: 'syllabus' as const })), now);
        }
      }

      await db.runAsync(
        'INSERT INTO syllabus_imports (id, course_id, source_kind, document_id, extracted, applied, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id(), courseId, record.sourceKind, record.documentId, JSON.stringify(record.extraction), JSON.stringify({ created, updated }), now],
      );
    });
    return { courseId, created, updated, examIds };
  },
};
