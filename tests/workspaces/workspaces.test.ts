/**
 * @jest-environment node
 */
import { clampRatio, paneKey, parsePane, validateWorkspace, WORKSPACE_TEMPLATES, workspacesRepo, type WorkspaceInput } from '@/database/repositories/workspaces';
import { TEMPLATES } from '@/features/workspaces/templates';

import { createTestDb } from '../helpers/nodeDb';

const T = new Date(2026, 11, 3, 12).getTime();

const base: WorkspaceInput = {
  name: 'Calculus lectures',
  template: 'lecture',
  left: { kind: 'document', id: 'd1' },
  right: { kind: 'notebook', id: 'n1' },
  ratio: 0.55,
  tools: ['focus', 'formulas'],
  courseId: null,
};

describe('pane references', () => {
  it('round-trips and rejects anything that is not a pane', () => {
    expect(parsePane('notebook:abc')).toEqual({ kind: 'notebook', id: 'abc' });
    expect(parsePane('tutor:new')).toEqual({ kind: 'tutor', id: 'new' });
    expect(parsePane(paneKey({ kind: 'document', id: 'a:b' }))).toEqual({ kind: 'document', id: 'a:b' });
    for (const bad of ['', 'notebook', 'notebook:', ':x', 'video:1', null, undefined]) expect(parsePane(bad)).toBeNull();
    expect(paneKey(null)).toBeNull();
  });

  it('keeps proportions inside the divider range', () => {
    expect(clampRatio(0.1)).toBe(0.25);
    expect(clampRatio(0.9)).toBe(0.75);
    expect(clampRatio(Number.NaN)).toBe(0.5);
    expect(clampRatio(0.6)).toBe(0.6);
  });
});

describe('templates', () => {
  it('cover every template with proportions the divider allows', () => {
    for (const t of WORKSPACE_TEMPLATES) {
      expect(TEMPLATES[t].ratio).toBe(clampRatio(TEMPLATES[t].ratio));
      expect(TEMPLATES[t].tools.length).toBeGreaterThan(0);
    }
  });
});

describe('workspaces repository', () => {
  it('creates, lists by last opened, saves layouts and deletes', async () => {
    const db = await createTestDb();
    const a = await workspacesRepo.create(db, base, T);
    const b = await workspacesRepo.create(db, { ...base, name: 'Signals homework', template: 'homework', left: null, right: null, tools: [] }, T + 10);
    expect((await workspacesRepo.list(db)).map((w) => w.id)).toEqual([b, a]);

    await workspacesRepo.markOpened(db, a, T + 20);
    expect((await workspacesRepo.list(db)).map((w) => w.id)).toEqual([a, b]);

    await workspacesRepo.saveLayout(db, a, { left: { kind: 'notebook', id: 'n1' }, right: { kind: 'tutor', id: 'c9' }, ratio: 0.95 }, T + 30);
    const got = await workspacesRepo.get(db, a);
    expect(got).toMatchObject({ name: 'Calculus lectures', left: { kind: 'notebook', id: 'n1' }, right: { kind: 'tutor', id: 'c9' }, ratio: 0.75, tools: ['focus', 'formulas'], lastOpenedAt: T + 20, updatedAt: T + 30 });

    await workspacesRepo.update(db, a, { ...base, name: '  Lectures  ', tools: ['stuck'] }, T + 40);
    expect(await workspacesRepo.get(db, a)).toMatchObject({ name: 'Lectures', tools: ['stuck'], left: base.left });

    await workspacesRepo.remove(db, b);
    expect(await workspacesRepo.get(db, b)).toBeNull();
  });

  it('refuses blank names and unknown templates', async () => {
    const db = await createTestDb();
    expect(validateWorkspace({ name: ' ', template: 'math' })).toBeTruthy();
    await expect(workspacesRepo.create(db, { ...base, name: '' })).rejects.toThrow();
    await expect(workspacesRepo.create(db, { ...base, template: 'cooking' as never })).rejects.toThrow();
  });

  it('names panes, and returns null for ones that were deleted', async () => {
    const db = await createTestDb();
    await db.runAsync("INSERT INTO notebooks (id, title, created_at, updated_at) VALUES ('n1', 'Week 4 notes', ?, ?)", [T, T]);
    expect(await workspacesRepo.paneTitle(db, { kind: 'notebook', id: 'n1' })).toBe('Week 4 notes');
    expect(await workspacesRepo.paneTitle(db, { kind: 'document', id: 'gone' })).toBeNull();
    expect(await workspacesRepo.paneTitle(db, { kind: 'tutor', id: 'new' })).toBe('New tutor conversation');
    expect(await workspacesRepo.paneTitle(db, null)).toBeNull();
  });
});
