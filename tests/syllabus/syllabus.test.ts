/**
 * @jest-environment node
 */
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { examPlansRepo } from '@/database/repositories/examPlans';
import { examsRepo } from '@/database/repositories/exams';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { syllabusRepo } from '@/database/repositories/syllabus';
import { findDate, heuristicExtract, inferYear } from '@/features/syllabus/heuristic';
import { buildReview, matchCourse, normalizeName, planFromReview, reviewProblems } from '@/features/syllabus/review';
import { cleanDate, cleanTime, parseExtraction, toTimestamp, type SyllabusExtraction } from '@/features/syllabus/schema';

import { createTestDb } from '../helpers/nodeDb';

const NOW = new Date(2026, 8, 1, 12, 0).getTime(); // 1 September 2026

const extraction = (over: Partial<SyllabusExtraction> = {}): SyllabusExtraction =>
  parseExtraction({
    course: { name: 'Signals and Systems', code: 'EE 201', professor: 'Dr. Ada Lovelace', officeHours: 'Tue 14:00–15:00' },
    books: ['Oppenheim, Signals and Systems'],
    objectives: ['Compute Fourier series of periodic signals', 'Analyse LTI systems with the Laplace transform'],
    topics: [
      { name: 'Fourier series', week: 1, chapters: '3' },
      { name: 'Laplace transform', week: 4, chapters: '9' },
    ],
    assessments: [
      { title: 'Midterm', kind: 'exam', date: '2026-10-14', time: '10:00', weightPercent: 30, notes: '' },
      { title: 'Problem set 1', kind: 'assignment', date: '2026-09-20', time: null, weightPercent: 5, notes: '' },
    ],
    meetings: [{ weekday: 'Monday', start: '9:00', end: '10:30', location: 'Room 4', kind: 'lecture' }],
    policies: ['One handwritten formula sheet allowed in exams'],
    ...over,
  }).extraction;

describe('extraction parsing and validation', () => {
  it('cleans dates and times', () => {
    expect(cleanDate('2026-2-3')).toBe('2026-02-03');
    expect(cleanDate('2026-02-30')).toBeNull();
    expect(cleanDate('next week')).toBeNull();
    expect(cleanTime('9:05')).toBe('09:05');
    expect(cleanTime('9 pm')).toBe('21:00');
    expect(cleanTime('12:15 am')).toBe('00:15');
    expect(cleanTime('25:00')).toBeNull();
    expect(cleanTime('9')).toBeNull();
  });

  it('keeps valid items, drops unusable ones and explains why', () => {
    const { extraction: x, warnings } = parseExtraction({
      course: { name: '  Signals  ', code: 'EE201' },
      topics: ['Fourier', { name: 'fourier' }, { name: '' }, { name: 'Sampling', week: 99 }],
      assessments: [
        { title: 'Final', kind: 'exam', date: '2026-12-40', weightPercent: 50 },
        { title: '', kind: 'quiz' },
        { title: 'Lab 1', kind: 'weird', date: '2026-09-10', time: '17:00', weightPercent: 150 },
        { title: 'Final', kind: 'exam', date: '2026-12-40' },
      ],
      meetings: [{ weekday: 'Funday', start: '9:00', end: '10:00' }, { weekday: 'wed', start: '14:00', end: '13:00' }, { weekday: 3, start: '2 pm', end: '3:30 pm', kind: 'lab' }],
      objectives: ['A', 'a', 'B'],
    });
    expect(x.course).toEqual({ name: 'Signals', code: 'EE201', professor: '', officeHours: '' });
    expect(x.topics).toEqual([
      { name: 'Fourier', week: null, chapters: '' },
      { name: 'Sampling', week: null, chapters: '' },
    ]);
    expect(x.assessments).toEqual([
      { title: 'Final', kind: 'exam', date: null, time: null, weightPercent: 50, notes: '' },
      { title: 'Lab 1', kind: 'other', date: '2026-09-10', time: '17:00', weightPercent: null, notes: '' },
    ]);
    expect(x.meetings).toEqual([{ weekday: 3, start: '14:00', end: '15:30', location: '', kind: 'lab' }]);
    expect(x.objectives).toEqual(['A', 'B']);
    expect(warnings.join('\n')).toMatch(/"2026-12-40" was not understood/);
    expect(warnings.join('\n')).toMatch(/without a title/);
    expect(warnings.join('\n')).toMatch(/weight of 150% was ignored/);
    expect(warnings.join('\n')).toMatch(/class time/);
  });

  it('never throws on garbage', () => {
    expect(parseExtraction(null).extraction.topics).toEqual([]);
    expect(parseExtraction('text').extraction.course.name).toBe('');
    expect(parseExtraction({ topics: 5, assessments: 'x' }).warnings).toEqual([]);
  });

  it('warns when weights add up to more than 100%', () => {
    const { warnings } = parseExtraction({ assessments: [{ title: 'A', weightPercent: 60 }, { title: 'B', weightPercent: 60 }] });
    expect(warnings.join()).toMatch(/120%/);
  });

  it('turns dates into local times: exams at 09:00, deadlines at 23:59 without a time', () => {
    expect(new Date(toTimestamp('2026-10-14', null, 'exam')!).getHours()).toBe(9);
    const due = new Date(toTimestamp('2026-10-14', null, 'assignment')!);
    expect([due.getHours(), due.getMinutes()]).toEqual([23, 59]);
    expect(new Date(toTimestamp('2026-10-14', '13:30', 'exam')!).getMinutes()).toBe(30);
    expect(toTimestamp(null, null, 'exam')).toBeNull();
  });
});

describe('offline reader', () => {
  it('infers the year of a day and month', () => {
    expect(inferYear(10, 14, NOW)).toBe(2026);
    expect(inferYear(1, 20, NOW)).toBe(2027);
    expect(findDate('Midterm on Oct 14', NOW)).toBe('2026-10-14');
    expect(findDate('due 3rd February 2027', NOW)).toBe('2027-02-03');
    expect(findDate('2026-11-02 final', NOW)).toBe('2026-11-02');
    expect(findDate('no date here', NOW)).toBeNull();
  });

  it('reads a plain syllabus into the same structure', () => {
    const text = [
      'EE 201 — Signals and Systems',
      'Instructor: Dr. Ada Lovelace, ada@example.edu',
      'Office hours: Tuesday 14:00-15:00, room 12',
      'Textbook: Oppenheim, Signals and Systems',
      '',
      'Lectures: Mon & Wed 9:00-10:30 Room 4',
      '',
      'Learning objectives',
      '- Compute Fourier series of periodic signals',
      '- Analyse LTI systems with the Laplace transform',
      '',
      'Schedule',
      'Week 1: Fourier series',
      'Week 2: Fourier transform',
      'Week 4: Laplace transform',
      '',
      'Grading',
      'Problem sets 20%',
      'Midterm exam — Oct 14 — 30%',
      'Final exam: December 9, 2026, 9:00 am, 50%',
      'A non-programmable calculator is permitted in exams.',
    ].join('\n');
    const { extraction: x } = heuristicExtract(text, NOW);
    expect(x.course).toMatchObject({ code: 'EE 201', name: 'Signals and Systems', professor: 'Dr. Ada Lovelace' });
    expect(x.course.officeHours).toMatch(/Tuesday/);
    expect(x.books).toEqual(['Oppenheim, Signals and Systems']);
    expect(x.objectives).toHaveLength(2);
    expect(x.topics.map((t) => [t.name, t.week])).toEqual([
      ['Fourier series', 1],
      ['Fourier transform', 2],
      ['Laplace transform', 4],
    ]);
    expect(x.assessments).toEqual([
      { title: 'Problem sets', kind: 'assignment', date: null, time: null, weightPercent: 20, notes: '' },
      { title: 'Midterm exam', kind: 'exam', date: '2026-10-14', time: null, weightPercent: 30, notes: '' },
      { title: 'Final exam', kind: 'exam', date: '2026-12-09', time: '09:00', weightPercent: 50, notes: '' },
    ]);
    expect(x.meetings.map((m) => [m.weekday, m.start, m.end, m.location])).toEqual([
      [1, '09:00', '10:30', 'Room 4'],
      [3, '09:00', '10:30', 'Room 4'],
    ]);
    expect(x.policies).toEqual(['A non-programmable calculator is permitted in exams.']);
  });
});

describe('review and deduplication', () => {
  it('matches a course by code, then by name', () => {
    const courses = [
      { id: 'a', name: 'Signals & Systems', code: 'EE-201' },
      { id: 'b', name: 'Calculus', code: '' },
    ] as never;
    expect(matchCourse({ name: 'x', code: 'ee 201', professor: '', officeHours: '' }, courses)?.courseId).toBe('a');
    expect(matchCourse({ name: 'CALCULUS', code: '', professor: '', officeHours: '' }, courses)?.courseId).toBe('b');
    expect(matchCourse({ name: 'Physics', code: 'PH1', professor: '', officeHours: '' }, courses)).toBeNull();
    expect(normalizeName('Week 3: Fourier Series!')).toBe('fourier series');
  });

  it('marks everything new for a new course and requires a name and exam dates', () => {
    const review = buildReview(extraction(), null);
    expect(review.targetCourseId).toBeNull();
    expect(review.topics.every((t) => t.status === 'new' && t.include)).toBe(true);
    expect(review.objectives.every((o) => !o.include)).toBe(true);
    expect(reviewProblems(review, '')).toEqual(['Give the new course a name, or choose an existing course']);
    review.assessments[0]!.value.at = null;
    expect(reviewProblems(review, 'Signals')).toEqual(['Midterm: an exam needs a date']);
  });

  it('applies a confirmed plan, then finds everything already there on a second import', async () => {
    const db = await createTestDb();
    const x = extraction();
    const review = buildReview(x, null);
    review.objectives[0]!.include = true;
    const { plan, counts } = planFromReview(review, {
      newCourse: { name: x.course.name, code: x.course.code, professor: x.course.professor, color: '#10B981', icon: 'zap' },
      applyCourseUpdates: false,
      topicConcepts: true,
      requirements: x.policies,
    });
    expect(counts).toEqual({ create: 1 + 2 + 1 + 1 + 1 + 1, update: 0, skip: 1 });
    const result = await syllabusRepo.apply(db, plan, { sourceKind: 'text', documentId: null, extraction: x }, NOW);
    expect(result.created).toBe(7);

    const courseId = result.courseId;
    expect((await coursesRepo.listTopics(db, courseId)).map((t) => t.name)).toEqual(['Fourier series', 'Laplace transform']);
    const exams = await examsRepo.listForCourse(db, courseId);
    expect(exams).toHaveLength(1);
    expect(exams[0]).toMatchObject({ title: 'Midterm', weightPercent: 30 });
    expect(new Date(exams[0]!.startsAt).getHours()).toBe(10);
    expect((await examPlansRepo.get(db, exams[0]!.id)).requirements).toEqual([{ text: 'One handwritten formula sheet allowed in exams', source: 'syllabus' }]);
    expect((await assignmentsRepo.listForCourse(db, courseId))[0]!.notes).toBe('Worth 5% of the grade.');
    expect(await coursesRepo.listMeetings(db, courseId)).toHaveLength(1);
    const concepts = await knowledgeRepo.listConcepts(db);
    expect(concepts.map((c) => c.name).sort()).toEqual(['Compute Fourier series of periodic signals', 'Fourier series', 'Laplace transform']);
    const record = await syllabusRepo.latestForCourse(db, courseId);
    expect(record?.extraction.books).toEqual(['Oppenheim, Signals and Systems']);

    // Second import of the same syllabus: matched to the course, everything already there.
    const courses = await coursesRepo.list(db);
    const match = matchCourse(x.course, courses);
    expect(match?.courseId).toBe(courseId);
    const again = buildReview(x, await syllabusRepo.snapshot(db, courseId), match!.reason);
    expect(again.topics.map((t) => t.status)).toEqual(['duplicate', 'duplicate']);
    expect(again.assessments.map((a) => a.status)).toEqual(['duplicate', 'duplicate']);
    expect(again.meetings.map((m) => m.status)).toEqual(['duplicate']);
    expect(again.objectives.map((o) => o.status)).toEqual(['duplicate', 'new']);
    expect(again.assessments.every((a) => !a.include)).toBe(true);
    const second = planFromReview(again, { newCourse: null, applyCourseUpdates: true, topicConcepts: true, requirements: [] });
    expect(second.counts.create).toBe(0);

    // Even forcing duplicates through creates nothing new.
    for (const t of again.topics) t.include = true;
    const forced = planFromReview(again, { newCourse: null, applyCourseUpdates: true, topicConcepts: true, requirements: [] });
    await syllabusRepo.apply(db, { ...forced.plan, newAssignments: [{ title: 'Problem set 1', dueAt: null, notes: '' }] }, { sourceKind: 'text', documentId: null, extraction: x }, NOW + 1000);
    expect(await coursesRepo.listTopics(db, courseId)).toHaveLength(2);
    expect(await assignmentsRepo.listForCourse(db, courseId)).toHaveLength(1);
  });

  it('marks a moved exam date as changed and updates the existing exam instead of adding one', async () => {
    const db = await createTestDb();
    const course = await coursesRepo.create(db, { name: 'Signals and Systems', code: '', professor: '', color: '#10B981', icon: 'zap', semesterId: null });
    const examId = await examsRepo.create(db, { courseId: course.id, title: 'Midterm', startsAt: new Date(2026, 9, 7, 10).getTime(), weightPercent: 25 });
    const review = buildReview(extraction(), await syllabusRepo.snapshot(db, course.id));
    expect(review.courseUpdates).toEqual({ code: 'EE 201', professor: 'Dr. Ada Lovelace' });
    const midterm = review.assessments[0]!;
    expect(midterm).toMatchObject({ status: 'changed', existingId: examId, include: true });
    expect(midterm.changes).toHaveLength(2);
    const { plan, counts } = planFromReview(review, { newCourse: null, applyCourseUpdates: true, topicConcepts: false, requirements: [] });
    expect(counts.update).toBe(2);
    await syllabusRepo.apply(db, plan, { sourceKind: 'manual', documentId: null, extraction: extraction() }, NOW);
    const exams = await examsRepo.listForCourse(db, course.id);
    expect(exams).toHaveLength(1);
    expect(new Date(exams[0]!.startsAt).getDate()).toBe(14);
    expect(exams[0]!.weightPercent).toBe(30);
    expect(await coursesRepo.get(db, course.id)).toMatchObject({ code: 'EE 201', professor: 'Dr. Ada Lovelace' });
    expect(await knowledgeRepo.listConcepts(db)).toEqual([]);
  });

  it('writes nothing when validation fails', async () => {
    const db = await createTestDb();
    const review = buildReview(extraction(), null);
    const { plan } = planFromReview(review, { newCourse: { name: '', code: '', professor: '', color: '#10B981', icon: 'zap' }, applyCourseUpdates: false, topicConcepts: false, requirements: [] });
    await expect(syllabusRepo.apply(db, plan, { sourceKind: 'text', documentId: null, extraction: extraction() }, NOW)).rejects.toThrow(/name/);
    expect(await coursesRepo.list(db)).toEqual([]);
  });
});
