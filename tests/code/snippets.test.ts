/**
 * @jest-environment node
 */
import { getSchemaVersion } from '@/database/migrations';
import {
  codeSnippetsRepo,
  MAX_SNIPPET_CHARS,
  validateSnippet,
  type SnippetInput,
} from '@/database/repositories/codeSnippets';

import { createTestDb } from '../helpers/nodeDb';

const T = new Date(2026, 11, 1).getTime();
const base: SnippetInput = {
  title: '  Bubble   sort ',
  language: 'javascript',
  code: 'console.log(1)',
  courseId: null,
  conceptId: null,
};

describe('code snippets (migration 19)', () => {
  it('creates the table at schema version 19 or later', async () => {
    const db = await createTestDb();
    expect(await getSchemaVersion(db)).toBeGreaterThanOrEqual(19);
    const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(code_snippets)');
    expect(cols.map((c) => c.name)).toEqual([
      'id',
      'title',
      'language',
      'code',
      'course_id',
      'concept_id',
      'origin',
      'created_at',
      'updated_at',
    ]);
  });

  it('validates, trims and stores snippets newest first', async () => {
    expect(validateSnippet({ ...base, title: ' ' })).toMatch(/name/);
    expect(validateSnippet({ ...base, language: 'cobol' as never })).toMatch(/language/);
    expect(validateSnippet({ ...base, code: 'x'.repeat(MAX_SNIPPET_CHARS + 1) })).toMatch(
      /limited/,
    );
    const db = await createTestDb();
    const a = await codeSnippetsRepo.create(db, base, T);
    const b = await codeSnippetsRepo.create(
      db,
      { ...base, title: 'Fib', language: 'python', code: 'print(1)', origin: 'imported' },
      T + 10,
    );
    expect(await codeSnippetsRepo.get(db, a)).toMatchObject({
      title: 'Bubble sort',
      language: 'javascript',
      origin: 'user',
    });
    expect((await codeSnippetsRepo.list(db)).map((s) => s.id)).toEqual([b, a]);
    expect((await codeSnippetsRepo.get(db, b))!.origin).toBe('imported');
    await expect(codeSnippetsRepo.create(db, { ...base, title: '' })).rejects.toThrow(/name/);
  });

  it('files snippets by course and concept and survives their deletion', async () => {
    const db = await createTestDb();
    await db.runAsync(
      "INSERT INTO courses (id, name, color, created_at, updated_at) VALUES ('c1', 'Algorithms', '#3B82F6', ?, ?)",
      [T, T],
    );
    await db.runAsync(
      "INSERT INTO concepts (id, course_id, name, created_at, updated_at) VALUES ('k1', 'c1', 'Recursion', ?, ?)",
      [T, T],
    );
    const filed = await codeSnippetsRepo.create(
      db,
      { ...base, courseId: 'c1', conceptId: 'k1' },
      T,
    );
    const loose = await codeSnippetsRepo.create(db, base, T + 1);
    expect((await codeSnippetsRepo.list(db, { courseId: 'c1' })).map((s) => s.id)).toEqual([filed]);
    expect((await codeSnippetsRepo.list(db, { courseId: null })).map((s) => s.id)).toEqual([loose]);
    expect((await codeSnippetsRepo.list(db, { conceptId: 'k1' })).map((s) => s.id)).toEqual([
      filed,
    ]);
    expect(await codeSnippetsRepo.get(db, filed)).toMatchObject({
      courseName: 'Algorithms',
      courseColor: '#3B82F6',
      conceptName: 'Recursion',
    });

    await db.runAsync("DELETE FROM concepts WHERE id = 'k1'");
    await db.runAsync("DELETE FROM courses WHERE id = 'c1'");
    expect(await codeSnippetsRepo.get(db, filed)).toMatchObject({
      courseId: null,
      conceptId: null,
      code: 'console.log(1)',
    });
  });

  it('updates in place and removes', async () => {
    const db = await createTestDb();
    const id = await codeSnippetsRepo.create(db, { ...base, origin: 'imported' }, T);
    await codeSnippetsRepo.update(
      db,
      id,
      { ...base, title: 'Renamed', code: 'let x = 2', origin: 'user' },
      T + 5,
    );
    expect(await codeSnippetsRepo.get(db, id)).toMatchObject({
      title: 'Renamed',
      code: 'let x = 2',
      origin: 'imported',
      updatedAt: T + 5,
      createdAt: T,
    });
    await codeSnippetsRepo.remove(db, id);
    expect(await codeSnippetsRepo.get(db, id)).toBeNull();
    await expect(codeSnippetsRepo.update(db, id, base)).rejects.toThrow(/no longer exists/);
  });
});
