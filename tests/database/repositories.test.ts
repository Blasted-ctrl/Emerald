/**
 * @jest-environment node
 */
import { assignmentsRepo } from '@/database/repositories/assignments';
import { coursesRepo } from '@/database/repositories/courses';
import { examsRepo } from '@/database/repositories/exams';
import { libraryRepo } from '@/database/repositories/library';
import { searchAll, toLikePattern } from '@/database/repositories/search';
import { semestersRepo } from '@/database/repositories/semesters';
import { mergeSettings, settingsRepo } from '@/database/repositories/settings';
import { distributeAcrossDays, studySessionsRepo } from '@/database/repositories/studySessions';
import { DEFAULT_SETTINGS } from '@/types/models';
import { addDays, startOfDay } from '@/utils/date';

import { createTestDb } from '../helpers/nodeDb';

const course = { name: 'Differential Equations', code: 'MATH 2414', color: '#10B981', icon: 'sigma' as const };

describe('coursesRepo', () => {
  it('creates, updates, archives and lists courses', async () => {
    const db = await createTestDb();
    const a = await coursesRepo.create(db, course);
    const b = await coursesRepo.create(db, { ...course, name: 'Digital Systems', code: 'EE 2310' });
    expect(a.sortOrder).toBe(0);
    expect(b.sortOrder).toBe(1);

    await coursesRepo.update(db, a.id, { ...course, professor: '  Dr. Okafor ' });
    expect((await coursesRepo.get(db, a.id))?.professor).toBe('Dr. Okafor');

    await coursesRepo.setArchived(db, b.id, true);
    expect((await coursesRepo.list(db)).map((c) => c.id)).toEqual([a.id]);
    expect(await coursesRepo.list(db, { includeArchived: true })).toHaveLength(2);
  });

  it('rejects invalid input', async () => {
    const db = await createTestDb();
    await expect(coursesRepo.create(db, { ...course, name: '  ' })).rejects.toThrow(/name/);
    await expect(coursesRepo.create(db, { ...course, color: 'green' })).rejects.toThrow(/colour/);
  });

  it('deleting a course cascades course data but keeps standalone work unfiled', async () => {
    const db = await createTestDb();
    const c = await coursesRepo.create(db, course);
    await coursesRepo.replaceMeetings(db, c.id, [
      { weekday: 1, startMinute: 600, endMinute: 690, location: 'ECSN 2.112', kind: 'lecture' },
    ]);
    await coursesRepo.addTopic(db, c.id, 'Laplace transforms');
    await assignmentsRepo.create(db, { courseId: c.id, title: 'Problem set 4', dueAt: Date.now() });
    await examsRepo.create(db, { courseId: c.id, title: 'Midterm', startsAt: Date.now() + 86_400_000 });
    await db.runAsync(
      "INSERT INTO notebooks (id, course_id, title, created_at, updated_at) VALUES ('nb1', ?, 'Lecture notes', 0, 0)",
      [c.id],
    );
    await studySessionsRepo.create(db, {
      courseId: c.id,
      kind: 'pomodoro',
      startedAt: 1000,
      endedAt: 2000,
      durationSeconds: 1,
    });

    const impact = await coursesRepo.deletionImpact(db, c.id);
    expect(impact).toMatchObject({ meetings: 1, topics: 1, assignments: 1, exams: 1, notebooks: 1, studySessions: 1 });

    await coursesRepo.remove(db, c.id);
    expect(await db.getFirstAsync('SELECT * FROM assignments')).toBeNull();
    expect(await db.getFirstAsync('SELECT * FROM course_meetings')).toBeNull();
    const nb = await db.getFirstAsync<{ course_id: string | null }>('SELECT course_id FROM notebooks');
    expect(nb).toEqual({ course_id: null });
    const s = await db.getFirstAsync<{ course_id: string | null }>('SELECT course_id FROM study_sessions');
    expect(s).toEqual({ course_id: null });
  });

  it('replaces meetings atomically and validates them', async () => {
    const db = await createTestDb();
    const c = await coursesRepo.create(db, course);
    await coursesRepo.replaceMeetings(db, c.id, [
      { weekday: 1, startMinute: 600, endMinute: 690, location: '', kind: 'lecture' },
      { weekday: 3, startMinute: 600, endMinute: 690, location: '', kind: 'lecture' },
    ]);
    await expect(
      coursesRepo.replaceMeetings(db, c.id, [
        { weekday: 2, startMinute: 700, endMinute: 650, location: '', kind: 'lab' },
      ]),
    ).rejects.toThrow(/after the start/);
    expect(await coursesRepo.listMeetings(db, c.id)).toHaveLength(2);
  });
});

describe('assignmentsRepo', () => {
  it('orders open work by due date and tracks completion', async () => {
    const db = await createTestDb();
    const c = await coursesRepo.create(db, course);
    const now = Date.now();
    const late = await assignmentsRepo.create(db, { courseId: c.id, title: 'Lab report', dueAt: now + 5e6 });
    const soon = await assignmentsRepo.create(db, { courseId: c.id, title: 'Quiz prep', dueAt: now + 1e6 });
    await assignmentsRepo.create(db, { courseId: c.id, title: 'Reading', dueAt: null });

    const open = await assignmentsRepo.listOpen(db);
    expect(open.map((a) => a.id).slice(0, 2)).toEqual([soon, late]);
    expect(open[0]!.course.name).toBe(course.name);

    await assignmentsRepo.setStatus(db, soon, 'done', now);
    const done = await assignmentsRepo.get(db, soon);
    expect(done?.completedAt).toBe(now);
    const progress = await assignmentsRepo.progressByCourse(db);
    expect(progress[0]).toMatchObject({ done: 1, total: 3 });

    await assignmentsRepo.setStatus(db, soon, 'todo');
    expect((await assignmentsRepo.get(db, soon))?.completedAt).toBeNull();
  });

  it('excludes archived courses from open lists', async () => {
    const db = await createTestDb();
    const c = await coursesRepo.create(db, course);
    await assignmentsRepo.create(db, { courseId: c.id, title: 'A', dueAt: null });
    await coursesRepo.setArchived(db, c.id, true);
    expect(await assignmentsRepo.listOpen(db)).toHaveLength(0);
  });
});

describe('examsRepo', () => {
  it('validates weight and duration', async () => {
    const db = await createTestDb();
    const c = await coursesRepo.create(db, course);
    await expect(
      examsRepo.create(db, { courseId: c.id, title: 'Final', startsAt: 1, weightPercent: 140 }),
    ).rejects.toThrow(/Weight/);
    await expect(
      examsRepo.create(db, { courseId: c.id, title: 'Final', startsAt: 1, durationMinutes: 0 }),
    ).rejects.toThrow(/Duration/);
  });
});

describe('studySessions', () => {
  it('splits a session that crosses midnight across both days', () => {
    const midnight = startOfDay(new Date(2026, 10, 30).getTime());
    const start = midnight - 30 * 60_000;
    const end = midnight + 30 * 60_000;
    const parts = distributeAcrossDays({ startedAt: start, endedAt: end, durationSeconds: 3600 });
    expect(parts).toHaveLength(2);
    expect(parts[0]!.seconds).toBeCloseTo(1800);
    expect(parts[1]!.day).toBe(midnight);
  });

  it('aggregates seconds per day, zero-filled', async () => {
    const db = await createTestDb();
    const day0 = startOfDay(new Date(2026, 10, 23).getTime());
    const at = (d: number, h: number) => addDays(day0, d) + h * 3_600_000;
    await studySessionsRepo.create(db, { courseId: null, kind: 'pomodoro', startedAt: at(0, 9), endedAt: at(0, 10), durationSeconds: 3000 });
    await studySessionsRepo.create(db, { courseId: null, kind: 'stopwatch', startedAt: at(2, 14), endedAt: at(2, 15), durationSeconds: 3600 });
    const perDay = await studySessionsRepo.secondsPerDay(db, day0, 7);
    expect(perDay).toEqual([3000, 0, 3600, 0, 0, 0, 0]);
  });
});

describe('settings', () => {
  it('round-trips and falls back to defaults for bad values', async () => {
    const db = await createTestDb();
    expect(await settingsRepo.load(db)).toEqual(DEFAULT_SETTINGS);
    await settingsRepo.save(db, 'dailyGoalMinutes', 90);
    await settingsRepo.save(db, 'themePreference', 'dark');
    const s = await settingsRepo.load(db);
    expect(s.dailyGoalMinutes).toBe(90);
    expect(s.themePreference).toBe('dark');

    const merged = mergeSettings({ dailyGoalMinutes: -4, themePreference: 'neon', focus: { workMinutes: 25 } });
    expect(merged.dailyGoalMinutes).toBe(DEFAULT_SETTINGS.dailyGoalMinutes);
    expect(merged.themePreference).toBe('system');
    expect(merged.focus.workMinutes).toBe(25);
    expect(merged.focus.breakMinutes).toBe(DEFAULT_SETTINGS.focus.breakMinutes);
  });

  it('keeps known accents, paper tones and start screens and rejects others', () => {
    const ok = mergeSettings({ accent: 'teal', paperTone: 'ivory', startScreen: 'notes' });
    expect([ok.accent, ok.paperTone, ok.startScreen]).toEqual(['teal', 'ivory', 'notes']);
    const bad = mergeSettings({ accent: 'violet', paperTone: 'black', startScreen: 'lab' });
    expect([bad.accent, bad.paperTone, bad.startScreen]).toEqual(['emerald', 'white', 'home']);
  });
});

describe('search', () => {
  it('finds courses, assignments and conversation messages; escapes wildcards', async () => {
    const db = await createTestDb();
    const c = await coursesRepo.create(db, course);
    await assignmentsRepo.create(db, { courseId: c.id, title: 'Laplace problem set', dueAt: null });
    await db.runAsync(
      "INSERT INTO ai_conversations (id, course_id, title, created_at, updated_at) VALUES ('cv', ?, 'Chat', 0, 0)",
      [c.id],
    );
    await db.runAsync(
      "INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES ('m1', 'cv', 'assistant', 'The Laplace transform of t is 1/s^2', 0)",
    );

    const results = await searchAll(db, 'laplace');
    expect(results.map((r) => r.kind).sort()).toEqual(['assignment', 'conversation']);
    expect(results.find((r) => r.kind === 'conversation')?.snippet).toContain('Laplace');

    expect((await searchAll(db, 'math 2414'))[0]?.kind).toBe('course');
    expect(await searchAll(db, '%')).toEqual([]);
    expect(await searchAll(db, '%%')).toEqual([]);
    expect(toLikePattern('50%_a')).toBe('%50\\%\\_a%');
  });

  it('counts due flashcards only', async () => {
    const db = await createTestDb();
    await db.runAsync("INSERT INTO flashcard_decks (id, name, created_at, updated_at) VALUES ('d', 'Deck', 0, 0)");
    await db.runAsync("INSERT INTO flashcards (id, deck_id, front, back, due_at, created_at, updated_at) VALUES ('f1','d','a','b', 100, 0, 0)");
    await db.runAsync("INSERT INTO flashcards (id, deck_id, front, back, due_at, created_at, updated_at) VALUES ('f2','d','a','b', 900, 0, 0)");
    expect(await libraryRepo.flashcardsDue(db, 500)).toBe(1);
  });
});

describe('semester dates', () => {
  it('stores days as local midnights and refuses an end before the start', async () => {
    const db = await createTestDb();
    const s = await semestersRepo.create(db, 'Spring 2027');
    await semestersRepo.setDates(db, s.id, new Date(2027, 0, 12, 15, 30).getTime(), new Date(2027, 4, 7, 9).getTime());
    const [saved] = await semestersRepo.list(db);
    expect(saved!.startDate).toBe(new Date(2027, 0, 12).getTime());
    expect(saved!.endDate).toBe(new Date(2027, 4, 7).getTime());
    await expect(semestersRepo.setDates(db, s.id, new Date(2027, 4, 7).getTime(), new Date(2027, 0, 12).getTime())).rejects.toThrow('end after');
    await semestersRepo.setDates(db, s.id, null, null);
    expect((await semestersRepo.list(db))[0]!.startDate).toBeNull();
  });
});
