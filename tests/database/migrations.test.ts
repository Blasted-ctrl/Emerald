/**
 * @jest-environment node
 */
import { getSchemaVersion, LATEST_SCHEMA_VERSION, migrate, MIGRATIONS } from '@/database/migrations';

import { createTestDb, NodeSqlDatabase } from '../helpers/nodeDb';

const REQUIRED_TABLES = [
  'settings',
  'semesters',
  'courses',
  'course_meetings',
  'topics',
  'assignments',
  'exams',
  'calendar_events',
  'notebooks',
  'notebook_pages',
  'strokes',
  'page_elements',
  'documents',
  'document_bookmarks',
  'pdf_annotations',
  'flashcard_decks',
  'flashcards',
  'flashcard_reviews',
  'practice_exams',
  'questions',
  'exam_attempts',
  'attempt_answers',
  'study_sessions',
  'ai_conversations',
  'ai_messages',
  'ai_usage',
  'study_guides',
  'document_page_text',
  'folders',
  'tags',
  'notebook_tags',
  'document_tags',
  'concepts',
  'concept_edges',
  'learning_evidence',
  'mistakes',
  'mistake_concepts',
  'mastery_cache',
];

describe('migrations', () => {
  it('creates every table and records the schema version', async () => {
    const db = await createTestDb();
    const rows = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    const names = rows.map((r) => r.name);
    for (const t of REQUIRED_TABLES) expect(names).toContain(t);
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
  });

  it('is idempotent', async () => {
    const db = await createTestDb();
    const result = await migrate(db);
    expect(result).toEqual({ from: LATEST_SCHEMA_VERSION, to: LATEST_SCHEMA_VERSION });
  });

  it('versions are strictly increasing', () => {
    for (let i = 1; i < MIGRATIONS.length; i++) {
      expect(MIGRATIONS[i]!.version).toBeGreaterThan(MIGRATIONS[i - 1]!.version);
    }
  });

  it('rolls back a failing migration and keeps the previous version', async () => {
    const db = new NodeSqlDatabase();
    await migrate(db);
    const broken = [
      ...MIGRATIONS,
      { version: LATEST_SCHEMA_VERSION + 1, name: 'broken', sql: 'CREATE TABLE x (a); NOT SQL;' },
    ];
    await expect(migrate(db, broken)).rejects.toThrow();
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    const x = await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name = 'x'");
    expect(x).toBeNull();
  });

  it('refuses to run against a newer schema', async () => {
    const db = await createTestDb();
    await db.execAsync(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION + 5}`);
    await expect(migrate(db)).rejects.toThrow(/newer than this build/);
  });

  it('enforces foreign keys', async () => {
    const db = await createTestDb();
    await expect(
      db.runAsync(
        "INSERT INTO assignments (id, course_id, title, created_at, updated_at) VALUES ('a', 'missing', 't', 0, 0)",
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
  });
});
