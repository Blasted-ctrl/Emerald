import type { SqlDatabase } from '@/database/types';

import { findRootReferences, KNOWN_FILE_FOLDERS, looksLikeRelativeFilePath, rootForms, rootPairs, topLevelFolder } from './paths';

/**
 * Generic database inspection used by backup and restore. Nothing here knows
 * the schema: tables and text columns are discovered at run time, so tables
 * added by later migrations are covered automatically.
 */

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

type MasterRow = { name: string; sql: string | null };

/** Ordinary user tables (no SQLite internals, virtual tables or their shadow tables). */
export async function listUserTables(db: SqlDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<MasterRow>(
    "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
  );
  const virtual = rows.filter((r) => /^\s*CREATE\s+VIRTUAL\s+TABLE/i.test(r.sql ?? '')).map((r) => r.name);
  return rows
    .map((r) => r.name)
    .filter((name) => !virtual.includes(name) && !virtual.some((v) => name.startsWith(`${v}_`)));
}

type ColumnRow = { name: string; type: string };

/** Columns that can hold text (declared TEXT/CHAR/CLOB, or untyped). */
export async function textColumns(db: SqlDatabase, table: string): Promise<string[]> {
  const cols = await db.getAllAsync<ColumnRow>(`PRAGMA table_info(${quote(table)})`);
  return cols.filter((c) => !c.type || /TEXT|CHAR|CLOB/i.test(c.type)).map((c) => c.name);
}

export async function tableCounts(db: SqlDatabase): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of await listUserTables(db)) {
    const row = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${quote(t)}`);
    out[t] = Number(row?.n ?? 0);
  }
  return out;
}

export type FileReferences = {
  /** Relative paths of files the database points at, by any means. */
  paths: Set<string>;
  /** References that are certainly files (absolute URIs, or relative paths in a known file folder): a missing one is reported. */
  required: Set<string>;
};

/**
 * Scans every text column for references to files below `root`: absolute
 * URIs or plain paths anywhere in the value (including inside JSON), and
 * whole values that look like relative paths ("documents/abc.pdf").
 */
export async function findFileReferences(db: SqlDatabase, root: string): Promise<FileReferences> {
  const paths = new Set<string>();
  const required = new Set<string>();
  const needles = rootForms(root);
  for (const table of await listUserTables(db)) {
    for (const col of await textColumns(db, table)) {
      const c = quote(col);
      for (const needle of needles) {
        const rows = await db.getAllAsync<{ v: string }>(
          `SELECT DISTINCT ${c} AS v FROM ${quote(table)} WHERE typeof(${c}) = 'text' AND instr(${c}, ?) > 0`,
          [needle],
        );
        for (const r of rows)
          for (const rel of findRootReferences(r.v, root)) {
            paths.add(rel);
            required.add(rel);
          }
      }
      const relRows = await db.getAllAsync<{ v: string }>(
        `SELECT DISTINCT ${c} AS v FROM ${quote(table)}
         WHERE typeof(${c}) = 'text' AND length(${c}) BETWEEN 3 AND 512 AND instr(${c}, '/') > 1 AND instr(${c}, ':') = 0`,
      );
      for (const r of relRows) {
        if (!looksLikeRelativeFilePath(r.v)) continue;
        paths.add(r.v);
        if ((KNOWN_FILE_FOLDERS as readonly string[]).includes(topLevelFolder(r.v))) required.add(r.v);
      }
    }
  }
  return { paths, required };
}

/**
 * Rewrites file URIs that point into `oldRoot` so they point into `newRoot`,
 * in every text column. Returns the number of rows changed.
 */
export async function remapFileRoots(db: SqlDatabase, oldRoot: string, newRoot: string): Promise<number> {
  const pairs = rootPairs(oldRoot, newRoot);
  if (!pairs.length) return 0;
  let changed = 0;
  await db.transaction(async () => {
    for (const table of await listUserTables(db)) {
      for (const col of await textColumns(db, table)) {
        const c = quote(col);
        for (const [from, to] of pairs) {
          const r = await db.runAsync(
            `UPDATE ${quote(table)} SET ${c} = replace(${c}, ?, ?) WHERE typeof(${c}) = 'text' AND instr(${c}, ?) > 0`,
            [from, to, from],
          );
          changed += r.changes;
        }
      }
    }
  });
  return changed;
}

const SECRET_KEY = /(token|secret|password|passwd|api[-_.]?key|credential)/i;

/**
 * Removes anything secret-looking from the settings table of a snapshot.
 * The AI access token lives in secure storage, never in SQLite; this is a
 * second line of defence in case a future feature stores one there.
 */
export async function stripSecrets(db: SqlDatabase): Promise<number> {
  const tables = await listUserTables(db);
  if (!tables.includes('settings')) return 0;
  const rows = await db.getAllAsync<{ key: string }>('SELECT key FROM settings');
  let removed = 0;
  for (const { key } of rows) {
    if (!SECRET_KEY.test(key)) continue;
    removed += (await db.runAsync('DELETE FROM settings WHERE key = ?', [key])).changes;
  }
  return removed;
}

/** SQLite's own consistency check. Returns null when the database is healthy. */
export async function integrityProblem(db: SqlDatabase): Promise<string | null> {
  const rows = await db.getAllAsync<Record<string, string>>('PRAGMA quick_check');
  const first = rows[0] ? Object.values(rows[0])[0] : undefined;
  if (rows.length === 1 && first === 'ok') return null;
  return rows
    .map((r) => Object.values(r)[0])
    .filter(Boolean)
    .slice(0, 3)
    .join('; ') || 'unknown problem';
}
