import type { SqlDatabase } from '../types';
import { migration001 } from './001_initial';
import { migration002 } from './002_ink_annotations';
import { migration003 } from './003_study_ai';
import { migration004 } from './004_calendar';
import { migration005 } from './005_notes_library';
import { migration006 } from './006_learning';
import { migration007 } from './007_lab';
import { migration009 } from './009_progress';
import { migration010 } from './010_recall';
import { migration011 } from './011_sources';
import { migration012 } from './012_exam_center';
import { migration013 } from './013_studio';
import { migration014 } from './014_notes_extras';
import { migration015 } from './015_formulas';
import { migration016 } from './016_portfolio';
import { migration018 } from './018_lessons';
import { migration019 } from './019_code_snippets';
import { migration020 } from './020_challenges';
import { migration021 } from './021_workspaces';
import { migration022 } from './022_observations';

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
  { version: 5, name: 'notes library: folders, favourites, tags, trash and PDF hashes', sql: migration005 },
  { version: 6, name: 'learner model, knowledge graph and mistake journal', sql: migration006 },
  { version: 7, name: 'lab experiments and predictions', sql: migration007 },
  { version: 9, name: 'progression: quests, achievements, wallet, cosmetics', sql: migration009 },
  { version: 10, name: 'recall covers on notebook pages', sql: migration010 },
  { version: 11, name: 'sources, retrieval, job queue and suggestions', sql: migration011 },
  { version: 12, name: 'exam command center, syllabus import, blueprints and drills', sql: migration012 },
  { version: 13, name: 'studio outputs, audio questions and learner progress', sql: migration013 },
  { version: 14, name: 'notes extras: page images, links, bookmarks, recently closed', sql: migration014 },
  { version: 15, name: 'formula and theorem library', sql: migration015 },
  { version: 16, name: 'portfolio', sql: migration016 },
  { version: 18, name: 'interactive lessons and blocks embedded in notes', sql: migration018 },
  { version: 19, name: 'code snippets', sql: migration019 },
  { version: 20, name: 'daily challenges', sql: migration020 },
  { version: 21, name: 'saved workspaces', sql: migration021 },
  { version: 22, name: 'learner observations', sql: migration022 },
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
