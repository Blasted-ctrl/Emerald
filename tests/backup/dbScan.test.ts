/**
 * @jest-environment node
 */
import { findFileReferences, integrityProblem, listUserTables, remapFileRoots, stripSecrets, tableCounts } from '@/services/backup/dbScan';

import { createTestDb } from '../helpers/nodeDb';
import { seed } from './seed';

const OLD = 'file:///data/user/0/app.emerald/files/';
const NEW = 'file:///data/user/10/app.emerald/files/';

describe('database scanning', () => {
  it('lists user tables and counts rows', async () => {
    const db = await createTestDb();
    await seed(db, OLD);
    const tables = await listUserTables(db);
    expect(tables).toContain('courses');
    expect(tables).toContain('study_guides');
    expect(tables.some((t) => t.startsWith('sqlite_'))).toBe(false);
    const counts = await tableCounts(db);
    expect(counts).toMatchObject({ courses: 1, documents: 1, flashcards: 1, ai_messages: 2, questions: 2 });
  });

  it('skips virtual tables and their shadow tables', async () => {
    const db = await createTestDb();
    await db.execAsync("CREATE VIRTUAL TABLE search_fts USING fts5(body); INSERT INTO search_fts (body) VALUES ('documents/x.pdf');");
    const tables = await listUserTables(db);
    expect(tables.filter((t) => t.startsWith('search_fts'))).toEqual([]);
  });

  it('finds relative paths, absolute URIs and URIs inside JSON', async () => {
    const db = await createTestDb();
    await seed(db, OLD);
    // A table and folder backup knows nothing about: still found, because it is scanned generically.
    await db.runAsync("INSERT INTO notebooks (id, title, created_at, updated_at) VALUES ('n1', 'Notes', 0, 0)");
    await db.runAsync("INSERT INTO notebook_pages (id, notebook_id, position, template, width, height, created_at, updated_at) VALUES ('pg1', 'n1', 0, 'lined', 1000, 1414, 0, 0)");
    await db.runAsync("INSERT INTO page_elements (id, page_id, kind, data, created_at, updated_at) VALUES ('el1', 'pg1', 'image', ?, 0, 0)", [
      JSON.stringify({ uri: `${OLD}notebook-images/pic.png`, elsewhere: 'file:///sdcard/Download/x.png' }),
    ]);
    const refs = await findFileReferences(db, OLD);
    expect([...refs.paths].sort()).toEqual(['documents/d1.pdf', 'flashcard-images/img1.jpg', 'notebook-images/pic.png']);
    expect([...refs.required].sort()).toEqual(['documents/d1.pdf', 'flashcard-images/img1.jpg', 'notebook-images/pic.png']);
    // Prose that merely contains a slash is not a file.
    expect(refs.paths.has('Problem set 3, part 2')).toBe(false);
  });

  it('remaps file URIs to a new document directory everywhere', async () => {
    const db = await createTestDb();
    await seed(db, OLD);
    const changed = await remapFileRoots(db, OLD, NEW);
    expect(changed).toBe(2);
    const card = await db.getFirstAsync<{ front_image: string }>('SELECT front_image FROM flashcards');
    expect(card?.front_image).toBe(`${NEW}flashcard-images/img1.jpg`);
    const msg = await db.getFirstAsync<{ attachments: string }>("SELECT attachments FROM ai_messages WHERE id = 'm1'");
    expect(JSON.parse(msg!.attachments).image).toBe(`${NEW}flashcard-images/img1.jpg`);
    const doc = await db.getFirstAsync<{ file_path: string }>('SELECT file_path FROM documents');
    expect(doc?.file_path).toBe('documents/d1.pdf');
    expect(await remapFileRoots(db, NEW, NEW)).toBe(0);
  });

  it('strips secret-looking settings but keeps the rest', async () => {
    const db = await createTestDb();
    await seed(db, OLD);
    expect(await stripSecrets(db)).toBe(1);
    const keys = (await db.getAllAsync<{ key: string }>('SELECT key FROM settings')).map((r) => r.key);
    expect(keys).toEqual(['displayName']);
  });

  it('reports a healthy database as healthy', async () => {
    const db = await createTestDb();
    expect(await integrityProblem(db)).toBeNull();
  });
});
