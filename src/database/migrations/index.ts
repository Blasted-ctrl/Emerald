import type { SqlDatabase } from '../types';
import { migration001 } from './001_initial';
import { migration002 } from './002_ink_annotations';
import { migration003 } from './003_study_ai';
import { migration004 } from './004_calendar';
import { migration006 } from './006_learning';

export type Migration = {
  version: number;
  name: string;
  sql: string;
};

/**
 * Ordered, append-only list. Never edit a shipped migration: add a new one.
 * Each migration runs inside a transaction together with the `user_version`
 * bump, so a failure leaves the database at the previous version.
 */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'initial schema', sql: migration001 },
  { version: 2, name: 'ink annotations and document text', sql: migration002 },
  { version: 3, name: 'AI tutor, flashcards and practice exams', sql: migration003 },
  { version: 4, name: 'calendar events, reminders and study plans', sql: migration004 },
  // Version 5 is reserved for a migration on another branch. Versions only need
  // to increase; 006 is idempotent, so it can be renumbered after 5 if needed.
  { version: 6, name: 'learner model, knowledge graph and mistake journal', sql: migration006 },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export async function getSchemaVersion(db: SqlDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

export async function migrate(
  db: SqlDatabase,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<{ from: number; to: number }> {
  const from = await getSchemaVersion(db);
  if (from > LATEST_SCHEMA_VERSION) {
    throw new Error(
      `Database schema v${from} is newer than this build supports (v${LATEST_SCHEMA_VERSION}). Update Emerald instead of downgrading.`,
    );
  }
  let current = from;
  for (const m of migrations) {
    if (m.version <= current) continue;
    await db.transaction(async () => {
      await db.execAsync(m.sql);
      await db.execAsync(`PRAGMA user_version = ${m.version}`);
    });
    current = m.version;
  }
  return { from, to: current };
}
