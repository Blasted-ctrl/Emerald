import { LATEST_SCHEMA_VERSION } from '@/database/migrations';

import { isSafeRelativePath } from './paths';

/**
 * A `.emerald` backup is a standard ZIP archive:
 *
 *   manifest.json          what is inside, with sizes and SHA-256 checksums
 *   database/emerald.db    a consistent single-file copy of the SQLite database
 *   files/<relative path>  every file the database refers to (PDFs, card images),
 *                          stored at its path relative to the document directory
 */
export const BACKUP_APP = 'emerald';
export const BACKUP_FORMAT = 1;
export const BACKUP_EXTENSION = '.emerald';
export const MANIFEST_ENTRY = 'manifest.json';
export const DATABASE_ENTRY = 'database/emerald.db';
export const FILES_PREFIX = 'files/';

export type ManifestFile = { path: string; size: number; sha256: string };

export type BackupManifest = {
  app: typeof BACKUP_APP;
  format: number;
  appVersion: string;
  schemaVersion: number;
  /** ISO 8601. */
  createdAt: string;
  platform: string;
  /** The document directory URI on the device that made the backup; file URIs in the database are remapped from it. */
  documentRoot: string;
  database: { entry: string; size: number; sha256: string };
  /** Row count per table. */
  counts: Record<string, number>;
  files: ManifestFile[];
  /** Files the database referred to that were already missing when the backup was made. */
  missingFiles: string[];
};

export function fileEntryName(relativePath: string): string {
  return FILES_PREFIX + relativePath;
}

export function buildManifest(input: {
  appVersion: string;
  schemaVersion: number;
  createdAt: number;
  platform: string;
  documentRoot: string;
  database: { size: number; sha256: string };
  counts: Record<string, number>;
  files: readonly ManifestFile[];
  missingFiles?: readonly string[];
}): BackupManifest {
  const files = [...input.files].sort((a, b) => a.path.localeCompare(b.path));
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    appVersion: input.appVersion,
    schemaVersion: input.schemaVersion,
    createdAt: new Date(input.createdAt).toISOString(),
    platform: input.platform,
    documentRoot: input.documentRoot,
    database: { entry: DATABASE_ENTRY, size: input.database.size, sha256: input.database.sha256 },
    counts: { ...input.counts },
    files,
    missingFiles: [...(input.missingFiles ?? [])].sort(),
  };
}

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

const SHA256 = /^[0-9a-f]{64}$/;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

/**
 * Checks a parsed manifest. Throws a `BackupValidationError` whose message
 * can be shown to the user as is.
 */
export function validateManifest(raw: unknown, latestSchema: number = LATEST_SCHEMA_VERSION): BackupManifest {
  const fail = (message: string): never => {
    throw new BackupValidationError(message);
  };
  if (!isObject(raw)) return fail('This file is not an Emerald backup.');
  if (raw.app !== BACKUP_APP) return fail('This file is not an Emerald backup.');
  if (typeof raw.format !== 'number' || !Number.isInteger(raw.format) || raw.format < 1)
    return fail('This backup is damaged: its format is missing.');
  if (raw.format > BACKUP_FORMAT)
    return fail('This backup was made by a newer version of Emerald. Update Emerald, then restore it.');
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1)
    return fail('This backup is damaged: its database version is missing.');
  if (raw.schemaVersion > latestSchema)
    return fail(
      `This backup holds a newer database (v${raw.schemaVersion}) than this version of Emerald supports (v${latestSchema}). Update Emerald, then restore it.`,
    );
  if (typeof raw.createdAt !== 'string' || Number.isNaN(Date.parse(raw.createdAt)))
    return fail('This backup is damaged: its date is missing.');
  if (typeof raw.documentRoot !== 'string' || !raw.documentRoot)
    return fail('This backup is damaged: its file locations are missing.');
  const database = raw.database;
  if (
    !isObject(database) ||
    database.entry !== DATABASE_ENTRY ||
    !isCount(database.size) ||
    database.size === 0 ||
    typeof database.sha256 !== 'string' ||
    !SHA256.test(database.sha256)
  )
    return fail('This backup is damaged: the database entry is invalid.');
  if (!isObject(raw.counts) || !Object.values(raw.counts).every(isCount))
    return fail('This backup is damaged: its contents list is invalid.');
  if (!Array.isArray(raw.files)) return fail('This backup is damaged: its file list is invalid.');
  const seen = new Set<string>();
  const files: ManifestFile[] = [];
  for (const f of raw.files as unknown[]) {
    if (!isObject(f) || !isSafeRelativePath(f.path) || !isCount(f.size) || typeof f.sha256 !== 'string' || !SHA256.test(f.sha256))
      return fail('This backup is damaged: its file list is invalid.');
    if (seen.has(f.path)) return fail('This backup is damaged: a file is listed twice.');
    seen.add(f.path);
    files.push({ path: f.path, size: f.size, sha256: f.sha256 });
  }
  const missing = Array.isArray(raw.missingFiles) ? (raw.missingFiles as unknown[]).filter((m): m is string => typeof m === 'string') : [];
  return {
    app: BACKUP_APP,
    format: raw.format,
    appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : 'unknown',
    schemaVersion: raw.schemaVersion,
    createdAt: raw.createdAt,
    platform: typeof raw.platform === 'string' ? raw.platform : 'unknown',
    documentRoot: raw.documentRoot,
    database: { entry: DATABASE_ENTRY, size: database.size, sha256: database.sha256 },
    counts: { ...(raw.counts as Record<string, number>) },
    files,
    missingFiles: missing,
  };
}

/** Throws when a computed checksum does not match the manifest. */
export function assertChecksum(label: string, expected: string, actual: string): void {
  if (expected.toLowerCase() !== actual.toLowerCase())
    throw new BackupValidationError(`This backup is damaged: ${label} does not match its checksum. Nothing was changed.`);
}

export function totalFileBytes(manifest: Pick<BackupManifest, 'files'>): number {
  return manifest.files.reduce((sum, f) => sum + f.size, 0);
}

/** What the user sees before confirming a restore. */
const SUMMARY_LABELS: [table: string, one: string, many: string][] = [
  ['courses', 'course', 'courses'],
  ['assignments', 'assignment', 'assignments'],
  ['exams', 'exam date', 'exam dates'],
  ['notebooks', 'notebook', 'notebooks'],
  ['notebook_pages', 'notebook page', 'notebook pages'],
  ['documents', 'PDF', 'PDFs'],
  ['flashcards', 'flashcard', 'flashcards'],
  ['practice_exams', 'practice exam', 'practice exams'],
  ['ai_conversations', 'tutor conversation', 'tutor conversations'],
  ['study_guides', 'study guide', 'study guides'],
  ['study_sessions', 'study session', 'study sessions'],
];

export function describeCounts(counts: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [table, one, many] of SUMMARY_LABELS) {
    const n = counts[table];
    if (n) out.push(`${n.toLocaleString()} ${n === 1 ? one : many}`);
  }
  return out;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[u]}`;
}
