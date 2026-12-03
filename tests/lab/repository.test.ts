/**
 * @jest-environment node
 */
import { getSchemaVersion, MIGRATIONS } from '@/database/migrations';
import { labRepo } from '@/database/repositories/lab';
import { CATALOGUE } from '@/features/lab/catalogue';
import { withVariable } from '@/features/lab/schema';

import { createTestDb } from '../helpers/nodeDb';

const msd = () => CATALOGUE.find((e) => e.id === 'mass-spring-damper')!.create();

describe('migration 007', () => {
  it('is registered as version 7 and creates the lab tables', async () => {
    expect(MIGRATIONS.find((m) => m.version === 7)?.name).toMatch(/lab/);
    const db = await createTestDb();
    expect(await getSchemaVersion(db)).toBeGreaterThanOrEqual(7);
    const rows = await db.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = rows.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['lab_experiments', 'lab_predictions']));
  });

  it('is safe to run twice', async () => {
    const db = await createTestDb();
    const sql = MIGRATIONS.find((m) => m.version === 7)!.sql;
    await expect(db.execAsync(sql)).resolves.toBeUndefined();
  });
});

describe('labRepo experiments', () => {
  it('saves, lists, updates, renames and removes experiments', async () => {
    const db = await createTestDb();
    const id = await labRepo.saveExperiment(db, { title: '  Light damping ', viz: msd() }, 1000);
    const saved = await labRepo.getExperiment(db, id);
    expect(saved).toMatchObject({ id, kind: 'mass-spring-damper', title: 'Light damping', valid: true, createdAt: 1000 });
    if (!saved?.valid) throw new Error('expected valid');
    expect(saved.viz.title).toBe('Light damping');

    const heavy = withVariable(msd(), 'c', 8);
    await labRepo.saveExperiment(db, { id, title: 'Heavy damping', viz: heavy }, 2000);
    const updated = await labRepo.getExperiment(db, id);
    expect(updated?.valid && updated.viz.variables.find((v) => v.name === 'c')?.value).toBe(8);
    expect(updated?.updatedAt).toBe(2000);

    const other = await labRepo.saveExperiment(db, { title: 'Sort', viz: CATALOGUE.find((e) => e.id === 'sorting')!.create() }, 3000);
    expect((await labRepo.listExperiments(db)).map((e) => e.id)).toEqual([other, id]);
    expect((await labRepo.listExperiments(db, { kind: 'mass-spring-damper' })).map((e) => e.id)).toEqual([id]);

    await labRepo.renameExperiment(db, id, 'Renamed', 4000);
    const renamed = await labRepo.getExperiment(db, id);
    expect(renamed?.title).toBe('Renamed');
    expect(renamed?.valid && renamed.viz.title).toBe('Renamed');

    await labRepo.removeExperiment(db, id);
    expect(await labRepo.getExperiment(db, id)).toBeNull();
  });

  it('rejects invalid schemas and empty titles', async () => {
    const db = await createTestDb();
    await expect(labRepo.saveExperiment(db, { title: 'x', viz: { version: 1, type: 'eval' } })).rejects.toThrow(/not valid/);
    await expect(labRepo.saveExperiment(db, { title: '  ', viz: msd() })).rejects.toThrow(/name/);
    await expect(labRepo.saveExperiment(db, { id: 'missing', title: 'x', viz: msd() })).rejects.toThrow(/no longer exists/);
  });

  it('reports a damaged row instead of returning it', async () => {
    const db = await createTestDb();
    await db.runAsync(
      "INSERT INTO lab_experiments (id, kind, title, schema, created_at, updated_at) VALUES ('bad', 'function-plot', 'Bad', '{\"version\":1,\"type\":\"function-plot\"}', 0, 0)",
    );
    const bad = await labRepo.getExperiment(db, 'bad');
    expect(bad?.valid).toBe(false);
    expect(bad && !bad.valid && bad.errors.length).toBeGreaterThan(0);
  });
});

describe('labRepo predictions', () => {
  it('records predictions, explanations and stats', async () => {
    const db = await createTestDb();
    const right = await labRepo.recordPrediction(
      db,
      {
        kind: 'mass-spring-damper',
        params: { variables: { c: 0.6 } },
        prediction: { value: 'underdamped' },
        reason: 'damping coefficient is far below critical',
        outcome: { value: 'underdamped', label: 'Underdamped' },
        correct: true,
      },
      100,
    );
    const wrong = await labRepo.recordPrediction(
      db,
      { kind: 'lru', params: { capacity: 3 }, prediction: { value: 4 }, reason: 'guess', outcome: { value: 7 }, correct: false },
      200,
    );
    await labRepo.setExplanation(db, wrong, '  Forgot that every miss after the cache fills evicts  ');

    const list = await labRepo.listPredictions(db);
    expect(list.map((p) => p.id)).toEqual([wrong, right]);
    expect(list[0]).toMatchObject({
      kind: 'lru',
      prediction: { value: 4 },
      outcome: { value: 7 },
      correct: false,
      explanation: 'Forgot that every miss after the cache fills evicts',
    });
    expect((await labRepo.listPredictions(db, { kind: 'mass-spring-damper' }))[0]!.correct).toBe(true);

    expect(await labRepo.predictionStats(db)).toEqual({ total: 2, correct: 1, reasoned: 1, explained: 1, wrong: 1 });
    await expect(labRepo.setExplanation(db, 'nope', 'x')).rejects.toThrow();

    await labRepo.removePrediction(db, right);
    expect((await labRepo.predictionStats(db)).total).toBe(1);
  });

  it('has zero stats on an empty table', async () => {
    const db = await createTestDb();
    expect(await labRepo.predictionStats(db)).toEqual({ total: 0, correct: 0, reasoned: 0, explained: 0, wrong: 0 });
  });
});
