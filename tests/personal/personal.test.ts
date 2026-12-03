/**
 * @jest-environment node
 */
import { observationsRepo, type Observation } from '@/database/repositories/observations';
import {
  inferSuggestions,
  loadObservationStats,
  timeBucket,
  type ObservationStats,
} from '@/features/personal/infer';
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  personalisationBlock,
  preferenceRules,
  sanitizePreferences,
  savePreferences,
} from '@/features/personal/preferences';
import { tutorInstructions } from '@/features/tutor/prompts';

import { createTestDb } from '../helpers/nodeDb';

jest.mock('@/services/ai/material', () => ({ CITATION_RULES: 'CITE-RULES' }));

const T = new Date(2026, 11, 3, 12).getTime();
const DAY = 86_400_000;

const obs = (o: Partial<Observation>): Observation => ({
  id: 'o',
  kind: 'difficulty',
  statement: 'Loses signs when expanding brackets',
  evidence: '',
  origin: 'user',
  sourceKey: null,
  shareWithTutor: true,
  courseId: null,
  conceptId: null,
  createdAt: T,
  updatedAt: T,
  ...o,
});

const empty: ObservationStats = {
  concepts: [],
  errors: [],
  evidence: { total: 0, withHints: 0, confident: 0, confidentWrong: 0, unsure: 0, unsureRight: 0 },
  studySeconds: { morning: 0, afternoon: 0, evening: 0, night: 0 },
};

describe('preferences', () => {
  it('adds nothing by default and keeps only known values', () => {
    expect(preferenceRules(DEFAULT_PREFERENCES)).toEqual([]);
    expect(personalisationBlock(DEFAULT_PREFERENCES, [])).toBeNull();
    const p = sanitizePreferences({
      depth: 'thorough',
      rigor: 'loud',
      sessionMinutes: 45,
      domains: ['ee', 'chess', 'math'],
      visuals: 'yes',
    });
    expect(p).toMatchObject({
      depth: 'thorough',
      rigor: 'balanced',
      sessionMinutes: 45,
      domains: ['math', 'ee'],
      visuals: true,
    });
    expect(sanitizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it('turns each choice into one written rule', () => {
    const rules = preferenceRules({
      ...DEFAULT_PREFERENCES,
      depth: 'brief',
      approach: 'direct',
      visuals: false,
      domains: ['ee'],
    });
    expect(rules).toHaveLength(4);
    expect(rules.join(' ')).toMatch(/brief/);
    expect(rules.join(' ')).toMatch(/Guided modes still withhold/);
    expect(rules.join(' ')).toMatch(/electrical engineering/);
  });

  it('round-trips through storage', async () => {
    const db = await createTestDb();
    expect(await loadPreferences(db)).toEqual(DEFAULT_PREFERENCES);
    await savePreferences(db, { ...DEFAULT_PREFERENCES, hints: 'on_request', domains: ['cs'] });
    expect(await loadPreferences(db)).toMatchObject({ hints: 'on_request', domains: ['cs'] });
  });
});

describe('what the tutor receives', () => {
  it('includes shared notes only, filtered by course, and nothing when sharing is off', () => {
    const list = [
      obs({ id: 'a', statement: 'Shared note' }),
      obs({ id: 'b', statement: 'Private note', shareWithTutor: false }),
      obs({ id: 'c', statement: 'Signals only', courseId: 'sig' }),
    ];
    const block = personalisationBlock(DEFAULT_PREFERENCES, list, 'calc')!;
    expect(block).toContain('Finds hard: Shared note');
    expect(block).not.toContain('Private note');
    expect(block).not.toContain('Signals only');
    expect(personalisationBlock(DEFAULT_PREFERENCES, list, 'sig')).toContain('Signals only');
    // A conversation with no course gets only the notes not tied to a course.
    expect(personalisationBlock(DEFAULT_PREFERENCES, list)).not.toContain('Signals only');
    expect(
      personalisationBlock({ ...DEFAULT_PREFERENCES, useObservations: false }, list),
    ).toBeNull();
  });

  it('goes after the tutor rules, and leaves the prompt unchanged when empty', () => {
    const base = {
      mode: 'guide' as const,
      courseName: null,
      hasMaterial: false,
      today: 'Thursday',
    };
    expect(tutorInstructions({ ...base, personal: null })).toBe(tutorInstructions(base));
    const withBlock = tutorInstructions({
      ...base,
      personal: personalisationBlock(DEFAULT_PREFERENCES, [obs({})]),
    });
    expect(withBlock.endsWith('Finds hard: Loses signs when expanding brackets')).toBe(true);
    expect(withBlock.indexOf('Mode:')).toBeLessThan(
      withBlock.indexOf('Notes the learner has confirmed'),
    );
  });
});

describe('suggestions from records', () => {
  it('needs enough evidence and skips anything already decided', () => {
    expect(inferSuggestions(empty, new Set())).toEqual([]);
    const stats: ObservationStats = {
      concepts: [
        { id: 'k1', name: 'Limits', courseId: 'c', attempts: 5, meanOutcome: 0.9 },
        { id: 'k2', name: 'Series', courseId: 'c', attempts: 6, meanOutcome: 0.4 },
        { id: 'k3', name: 'Taylor', courseId: 'c', attempts: 3, meanOutcome: 0.1 },
      ],
      errors: [
        { type: 'algebra', count: 3 },
        { type: 'notation', count: 2 },
      ],
      evidence: {
        total: 12,
        withHints: 7,
        confident: 8,
        confidentWrong: 3,
        unsure: 4,
        unsureRight: 4,
      },
      studySeconds: { morning: 3600, afternoon: 0, evening: 5 * 3600, night: 0 },
    };
    const keys = inferSuggestions(stats, new Set()).map((s) => s.sourceKey);
    expect(keys).toEqual([
      'strength:k1',
      'difficulty:k2',
      'errors:algebra',
      'hints',
      'calibration:over',
      'time:evening',
    ]);
    expect(
      inferSuggestions(stats, new Set(['hints', 'strength:k1'])).map((s) => s.sourceKey),
    ).not.toContain('hints');
  });

  it('buckets the hours of the day', () => {
    expect([4, 5, 11, 12, 16, 17, 21, 22].map(timeBucket)).toEqual([
      'night',
      'morning',
      'morning',
      'afternoon',
      'afternoon',
      'evening',
      'evening',
      'night',
    ]);
  });

  it('reads the stats from the database', async () => {
    const db = await createTestDb();
    await db.runAsync(
      "INSERT INTO concepts (id, name, created_at, updated_at) VALUES ('k1', 'Limits', ?, ?)",
      [T, T],
    );
    for (let i = 0; i < 4; i++) {
      await db.runAsync(
        "INSERT INTO learning_evidence (id, concept_id, source_kind, occurred_at, outcome, hints_used, kind, confidence, created_at) VALUES (?, 'k1', 'manual', ?, 1, ?, 'recall', 5, ?)",
        [`e${i}`, T - i * DAY, i % 2, T],
      );
    }
    await db.runAsync(
      "INSERT INTO learning_evidence (id, concept_id, source_kind, occurred_at, outcome, kind, created_at) VALUES ('old', 'k1', 'manual', ?, 0, 'recall', ?)",
      [T - 200 * DAY, T],
    );
    const stats = await loadObservationStats(db, T);
    expect(stats.concepts).toEqual([
      { id: 'k1', name: 'Limits', courseId: null, attempts: 4, meanOutcome: 1 },
    ]);
    expect(stats.evidence).toMatchObject({
      total: 4,
      withHints: 2,
      confident: 4,
      confidentWrong: 0,
    });
  });
});

describe('observations repository', () => {
  it('creates, edits, hides from the tutor and deletes', async () => {
    const db = await createTestDb();
    const id = await observationsRepo.create(
      db,
      {
        kind: 'goal',
        statement: '  Pass Signals with an A  ',
        evidence: '',
        shareWithTutor: true,
        courseId: null,
        conceptId: null,
      },
      T,
    );
    expect(await observationsRepo.get(db, id)).toMatchObject({
      statement: 'Pass Signals with an A',
      origin: 'user',
    });
    await observationsRepo.setShared(db, id, false, T + 1);
    expect((await observationsRepo.get(db, id))!.shareWithTutor).toBe(false);
    await observationsRepo.remove(db, id);
    expect(await observationsRepo.list(db)).toEqual([]);
    await expect(
      observationsRepo.create(db, {
        kind: 'goal',
        statement: ' ',
        evidence: '',
        shareWithTutor: true,
        courseId: null,
        conceptId: null,
      }),
    ).rejects.toThrow();
  });

  it('keeps or dismisses suggestions once, and deleting a kept one does not bring it back', async () => {
    const db = await createTestDb();
    const s = {
      kind: 'habit' as const,
      statement: 'Often reaches for a hint',
      evidence: '7 of 12',
      sourceKey: 'hints',
      courseId: null,
      conceptId: null,
    };
    const id = await observationsRepo.keep(db, s, 'Uses hints early', T);
    expect(await observationsRepo.list(db)).toMatchObject([
      { id, statement: 'Uses hints early', origin: 'records', sourceKey: 'hints' },
    ]);
    await observationsRepo.remove(db, id, T + 1);
    expect(await observationsRepo.list(db)).toEqual([]);
    expect((await observationsRepo.decidedKeys(db)).has('hints')).toBe(true);

    await observationsRepo.dismiss(db, { ...s, sourceKey: 'time:evening' }, T);
    expect([...(await observationsRepo.decidedKeys(db))].sort()).toEqual(['hints', 'time:evening']);
    // Keeping after dismissing reactivates the same row.
    await observationsRepo.keep(db, { ...s, sourceKey: 'time:evening' }, undefined, T + 2);
    expect((await observationsRepo.list(db)).map((o) => o.sourceKey)).toEqual(['time:evening']);
    await observationsRepo.clear(db);
    expect((await observationsRepo.decidedKeys(db)).size).toBe(0);
  });
});
