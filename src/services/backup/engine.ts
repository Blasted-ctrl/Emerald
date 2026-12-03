import { strFromU8, strToU8 } from 'fflate';

import { getSchemaVersion, LATEST_SCHEMA_VERSION, migrate } from '@/database/migrations';
import { settingsRepo } from '@/database/repositories/settings';
import type { SqlDatabase } from '@/database/types';

import { buildDataExport } from './dataExport';
import { buildNotesExport } from './notesExport';
import { findFileReferences, integrityProblem, remapFileRoots, stripSecrets, tableCounts } from './dbScan';
import {
  assertChecksum,
  BackupValidationError,
  buildManifest,
  DATABASE_ENTRY,
  fileEntryName,
  formatBytes,
  MANIFEST_ENTRY,
  totalFileBytes,
  validateManifest,
  type BackupManifest,
  type ManifestFile,
} from './manifest';
import { folderUri, KNOWN_FILE_FOLDERS, resolveRelative, topLevelFolder } from './paths';
import type { BackupEnv, BackupFileSystem, ProgressHandler, ProgressStep } from './types';
import { extractZipEntry, readZipDirectory, readZipEntry, writeZip, ZipFormatError, type ZipEntry, type ZipInput } from './zip';

/** Settings raw key holding the epoch ms of the last completed backup. */
export const LAST_BACKUP_KEY = 'backup.last';
/** Pre-restore safety copies live here, inside the app's own storage. */
export const SAFETY_FOLDER = 'backups/';
const SAFETY_PREFIX = 'before-restore-';
const SAFETY_KEEP = 2;
const RESTORE_AREA = '.emerald-restore/';
const JOURNAL = 'journal.json';

export const STORED_EXTENSIONS = /\.(pdf|jpe?g|png|webp|gif|heic|heif|mp4|m4a|mp3|zip|emerald)$/i;

let busy: string | null = null;

/** Runs one backup/restore/export at a time; a second request fails fast instead of interleaving. */
export async function exclusive<T>(what: string, task: () => Promise<T>): Promise<T> {
  if (busy) throw new Error(`Please wait: ${busy} is still running.`);
  busy = what;
  try {
    return await task();
  } finally {
    busy = null;
  }
}

export function reporter(onProgress?: ProgressHandler) {
  return (step: ProgressStep, message: string, fraction?: number) => onProgress?.({ step, message, fraction });
}

function ensureSpace(fs: BackupFileSystem, needed: number, what: string): void {
  const free = fs.availableSpace();
  if (free != null && free < needed)
    throw new Error(`Not enough free space to ${what}: it needs about ${formatBytes(needed)}, and ${formatBytes(free)} is free.`);
}

export function stamp(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '-');
}

export function backupFileName(ms: number): string {
  return `Emerald backup ${stamp(ms).slice(0, 16)}.emerald`;
}

export async function writeText(fs: BackupFileSystem, uri: string, text: string): Promise<void> {
  const sink = fs.openWrite(uri);
  try {
    await sink.write(strToU8(text));
  } finally {
    sink.close();
  }
}

export async function readText(fs: BackupFileSystem, uri: string): Promise<string> {
  const src = fs.openRead(uri);
  try {
    return strFromU8(await src.read(0, src.size));
  } finally {
    src.close();
  }
}

// ---------------------------------------------------------------------------
// Backup

export type BackupResult = { uri: string; manifest: BackupManifest; bytes: number };

/**
 * Writes a complete `.emerald` archive to `destUri`: a consistent snapshot
 * of the database plus every file it refers to. The archive is written to a
 * `.partial` file and only renamed into place once its directory checks out.
 */
export function createBackup(env: BackupEnv, destUri: string, onProgress?: ProgressHandler): Promise<BackupResult> {
  return exclusive('a backup', () => createBackupUnlocked(env, destUri, onProgress));
}

async function createBackupUnlocked(env: BackupEnv, destUri: string, onProgress?: ProgressHandler): Promise<BackupResult> {
  const { fs, host } = env;
  const report = reporter(onProgress);
  const now = env.now?.() ?? Date.now();
  const root = folderUri(fs.documentRoot);
  const work = `${folderUri(fs.cacheRoot)}emerald-backup-${now}/`;
  const snapshot = `${work}emerald.db`;
  const partial = `${destUri}.partial`;
  fs.remove(work);
  fs.makeDirectory(work);
  try {
    report('snapshot', 'Copying the database…');
    await host.snapshotTo(snapshot);
    const snap = await host.openFile(snapshot);
    let schemaVersion: number;
    let counts: Record<string, number>;
    let refs: Awaited<ReturnType<typeof findFileReferences>>;
    try {
      const problem = await integrityProblem(snap);
      if (problem) throw new Error(`The database failed SQLite's consistency check (${problem}), so it was not backed up.`);
      await stripSecrets(snap);
      schemaVersion = await getSchemaVersion(snap);
      counts = await tableCounts(snap);
      refs = await findFileReferences(snap, root);
    } finally {
      await snap.close();
    }

    report('scan', 'Checking your files…');
    const files: ManifestFile[] = [];
    const missing: string[] = [];
    const candidates = [...refs.paths].sort();
    for (let i = 0; i < candidates.length; i++) {
      const rel = candidates[i]!;
      const size = fs.size(resolveRelative(root, rel));
      if (size == null) {
        if (refs.required.has(rel)) missing.push(rel);
        continue;
      }
      files.push({ path: rel, size, sha256: await fs.sha256(resolveRelative(root, rel)) });
      report('scan', `Checking your files (${i + 1} of ${candidates.length})…`, (i + 1) / candidates.length);
    }

    const dbSize = fs.size(snapshot);
    if (!dbSize) throw new Error('The database copy is empty.');
    const manifest = buildManifest({
      appVersion: env.appVersion,
      schemaVersion,
      createdAt: now,
      platform: env.platform,
      documentRoot: root,
      database: { size: dbSize, sha256: await fs.sha256(snapshot) },
      counts,
      files,
      missingFiles: missing,
    });

    ensureSpace(fs, dbSize + totalFileBytes(manifest) + 8 * 1024 * 1024, 'make a backup');
    const inputs: ZipInput[] = [
      { name: MANIFEST_ENTRY, bytes: strToU8(JSON.stringify(manifest, null, 2)), compress: true },
      { name: DATABASE_ENTRY, size: dbSize, open: () => fs.openRead(snapshot), compress: true },
      ...manifest.files.map(
        (f): ZipInput => ({
          name: fileEntryName(f.path),
          size: f.size,
          open: () => fs.openRead(resolveRelative(root, f.path)),
          compress: !STORED_EXTENSIONS.test(f.path),
        }),
      ),
    ];
    fs.remove(partial);
    const sink = fs.openWrite(partial);
    let bytes: number;
    try {
      bytes = await writeZip(sink, inputs, {
        mtime: now,
        onProgress: (done, total) =>
          report('archive', `Packing ${formatBytes(done)} of ${formatBytes(total)}…`, total ? done / total : 1),
      });
    } finally {
      sink.close();
    }
    // Read the archive back before trusting it.
    await inspectArchive(fs, partial);
    fs.remove(destUri);
    await fs.move(partial, destUri);
    return { uri: destUri, manifest, bytes };
  } catch (e) {
    fs.remove(partial);
    throw e;
  } finally {
    fs.remove(work);
  }
}

// ---------------------------------------------------------------------------
// Inspect

export type BackupInfo = { manifest: BackupManifest; archiveBytes: number };

async function inspectArchive(fs: BackupFileSystem, uri: string): Promise<BackupInfo & { entries: Map<string, ZipEntry> }> {
  const src = fs.openRead(uri);
  try {
    const entries = await readZipDirectory(src);
    const manifestEntry = entries.get(MANIFEST_ENTRY);
    if (!manifestEntry) throw new BackupValidationError('This file is not an Emerald backup.');
    let raw: unknown;
    try {
      raw = JSON.parse(strFromU8(await readZipEntry(src, manifestEntry, 8 * 1024 * 1024)));
    } catch (e) {
      if (e instanceof ZipFormatError) throw e;
      throw new BackupValidationError('This backup is damaged: its contents list cannot be read.');
    }
    const manifest = validateManifest(raw);
    const dbEntry = entries.get(DATABASE_ENTRY);
    if (!dbEntry || dbEntry.size !== manifest.database.size)
      throw new BackupValidationError('This backup is damaged: the database is missing or incomplete.');
    for (const f of manifest.files) {
      const entry = entries.get(fileEntryName(f.path));
      if (!entry || entry.size !== f.size)
        throw new BackupValidationError(`This backup is damaged: ${f.path} is missing or incomplete.`);
    }
    return { manifest, archiveBytes: src.size, entries };
  } finally {
    src.close();
  }
}

/** Reads and validates a backup's manifest and structure without changing anything. */
export async function inspectBackup(env: Pick<BackupEnv, 'fs'>, uri: string): Promise<BackupInfo> {
  const { manifest, archiveBytes } = await inspectArchive(env.fs, uri);
  return { manifest, archiveBytes };
}

// ---------------------------------------------------------------------------
// Restore

type Move = { from: string; to: string };
/** Written before the swap and after every rename, so an interrupted swap can be undone exactly. */
type Journal = { phase: 'swap' | 'done'; startedAt: number; moves: Move[]; performed: number };

export type RestoreResult = {
  manifest: BackupManifest;
  /** Copy of the data that was on the device before the restore. Restoring it undoes the restore. */
  safetyBackupUri: string;
  counts: Record<string, number>;
};

/**
 * Replaces all data on the device with a backup.
 *
 * Order of work, so a failure at any point leaves the original data intact:
 * 1. Validate the archive (manifest, structure, schema version).
 * 2. Extract the database and every file into a staging folder, checking
 *    CRC-32 and SHA-256 of each one.
 * 3. Open the staged database: SQLite consistency check, migrate it to this
 *    app's schema, rewrite file URIs for this device's folder.
 * 4. Save a full backup of the current data inside the app (undo point).
 * 5. Close the live database and swap by renames, writing a journal first so
 *    an interrupted swap can be rolled back on the next start. Any failure
 *    renames everything back and reopens the original database.
 */
export function restoreBackup(env: BackupEnv, uri: string, onProgress?: ProgressHandler): Promise<RestoreResult> {
  return exclusive('a restore', () => restoreUnlocked(env, uri, onProgress));
}

async function restoreUnlocked(env: BackupEnv, uri: string, onProgress?: ProgressHandler): Promise<RestoreResult> {
  const { fs, host } = env;
  const report = reporter(onProgress);
  const now = env.now?.() ?? Date.now();
  const root = folderUri(fs.documentRoot);
  const area = root + RESTORE_AREA;
  const journalUri = area + JOURNAL;
  const staging = `${area}staging/`;
  const stagedDb = `${staging}emerald.db`;
  const stagedFiles = `${staging}files/`;
  const previous = `${area}previous/`;

  const earlier = await loadJournal(fs, journalUri);
  if (earlier.present && earlier.journal?.phase !== 'done')
    throw new Error('An earlier restore was interrupted. Restart Emerald so it can put your data back, then try again.');

  report('verify', 'Checking the backup…');
  const { manifest, entries } = await inspectArchive(fs, uri);
  const restoreBytes = manifest.database.size + totalFileBytes(manifest);
  ensureSpace(fs, restoreBytes + 16 * 1024 * 1024, 'restore this backup');

  fs.remove(area);
  fs.makeDirectory(staging);
  let swapped = false;
  try {
    // 2. Extract and verify.
    const src = fs.openRead(uri);
    try {
      let done = 0;
      const extract = async (entry: ZipEntry, dest: string, expected: string, label: string) => {
        const sink = fs.openWrite(dest);
        try {
          await extractZipEntry(src, entry, sink, {
            onBytes: (n) =>
              report('extract', `Unpacking ${formatBytes(done + n)} of ${formatBytes(restoreBytes)}…`, restoreBytes ? (done + n) / restoreBytes : 1),
          });
        } catch (e) {
          if (e instanceof ZipFormatError) throw new BackupValidationError(`This backup is damaged: ${e.message} Nothing was changed.`);
          throw e;
        } finally {
          sink.close();
        }
        done += entry.size;
        assertChecksum(label, expected, await fs.sha256(dest));
      };
      await extract(entries.get(DATABASE_ENTRY)!, stagedDb, manifest.database.sha256, 'the database');
      for (const f of manifest.files) {
        await extract(entries.get(fileEntryName(f.path))!, resolveRelative(stagedFiles, f.path), f.sha256, f.path);
      }
    } finally {
      src.close();
    }

    // 3. Prepare the staged database.
    report('prepare', 'Preparing the restored database…');
    const staged = await host.openFile(stagedDb);
    let counts: Record<string, number>;
    try {
      const problem = await integrityProblem(staged);
      if (problem) throw new BackupValidationError(`This backup is damaged: its database failed SQLite's consistency check (${problem}). Nothing was changed.`);
      const version = await getSchemaVersion(staged);
      if (version > LATEST_SCHEMA_VERSION)
        throw new BackupValidationError('This backup holds a newer database than this version of Emerald supports. Update Emerald, then restore it.');
      await migrate(staged);
      await remapFileRoots(staged, manifest.documentRoot, root);
      const created = Date.parse(manifest.createdAt);
      await settingsRepo.setRaw(staged, LAST_BACKUP_KEY, created, created);
      counts = await tableCounts(staged);
    } finally {
      await staged.close();
    }

    // 4. Undo point: everything currently on the device.
    fs.makeDirectory(root + SAFETY_FOLDER);
    const safetyBackupUri = `${root}${SAFETY_FOLDER}${SAFETY_PREFIX}${stamp(now)}.emerald`;
    const safety = await createBackupUnlocked(env, safetyBackupUri, (p) =>
      report('safety', `Saving a copy of your current data: ${p.message.charAt(0).toLowerCase()}${p.message.slice(1)}`, p.fraction),
    );

    // 5. Swap.
    report('swap', 'Replacing your data…');
    const folders = new Set<string>(KNOWN_FILE_FOLDERS);
    for (const f of [...manifest.files, ...safety.manifest.files]) folders.add(topLevelFolder(f.path));
    try {
      await host.closeMain();
    } catch (e) {
      await host.openMain().catch(() => undefined);
      throw e;
    }
    const main = host.mainDatabaseUri;
    const moves: Move[] = [];
    for (const suffix of ['', '-wal', '-shm', '-journal'])
      if (fs.exists(main + suffix)) moves.push({ from: main + suffix, to: `${previous}db/emerald.db${suffix}` });
    for (const folder of folders)
      if (fs.exists(root + encodeURIComponent(folder)))
        moves.push({ from: root + encodeURIComponent(folder), to: `${previous}files/${encodeURIComponent(folder)}` });
    moves.push({ from: stagedDb, to: main });
    for (const folder of fs.list(stagedFiles))
      moves.push({ from: stagedFiles + encodeURIComponent(folder), to: root + encodeURIComponent(folder) });

    await writeJournal(fs, journalUri, { phase: 'swap', startedAt: now, moves, performed: 0 });
    swapped = true;
    const performed: Move[] = [];
    try {
      for (const m of moves) {
        await fs.move(m.from, m.to);
        performed.push(m);
        await writeJournal(fs, journalUri, { phase: 'swap', startedAt: now, moves, performed: performed.length });
      }
      await host.openMain();
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      await host.closeMain().catch(() => undefined);
      try {
        await rollBack(fs, performed);
      } catch {
        throw new Error(
          `The restore failed (${reason}) and Emerald could not put everything back yet. Restart Emerald: it finishes putting your data back when it starts.`,
        );
      }
      fs.remove(area);
      await host.openMain();
      throw new Error(`The restore could not be completed, so your data was left as it was. (${reason})`);
    }
    // Committed: the restored database is open. From here on nothing may roll it back.
    try {
      await writeJournal(fs, journalUri, { phase: 'done', startedAt: now, moves, performed: moves.length });
    } catch {
      fs.remove(journalUri);
      fs.remove(`${journalUri}.tmp`);
    }
    try {
      fs.remove(area);
      pruneSafetyBackups(fs, uri);
    } catch (e) {
      console.warn('[backup] cleanup after restore', e);
    }
    return { manifest, safetyBackupUri: safety.uri, counts };
  } finally {
    // Before the swap, staging is all there is to clean up; the live data was never touched.
    if (!swapped) fs.remove(area);
  }
}

async function readJournal(fs: BackupFileSystem, uri: string): Promise<Journal | null> {
  try {
    const parsed = JSON.parse(await readText(fs, uri)) as Journal;
    return parsed && Array.isArray(parsed.moves) && typeof parsed.performed === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The journal is replaced via a fully written `.tmp` file. If the app dies
 * between removing the old journal and renaming the new one into place, the
 * `.tmp` file is complete and is read instead.
 */
async function loadJournal(fs: BackupFileSystem, uri: string): Promise<{ present: boolean; journal: Journal | null }> {
  if (fs.exists(uri)) return { present: true, journal: await readJournal(fs, uri) };
  if (fs.exists(`${uri}.tmp`)) return { present: true, journal: await readJournal(fs, `${uri}.tmp`) };
  return { present: false, journal: null };
}

async function writeJournal(fs: BackupFileSystem, uri: string, journal: Journal): Promise<void> {
  const tmp = `${uri}.tmp`;
  fs.remove(tmp);
  await writeText(fs, tmp, JSON.stringify(journal));
  fs.remove(uri);
  await fs.move(tmp, uri);
}

/** Moves things back, newest first. Never deletes: anything in the way is set aside. */
async function rollBack(fs: BackupFileSystem, performed: readonly Move[]): Promise<void> {
  for (const m of [...performed].reverse()) {
    if (!fs.exists(m.to)) continue;
    if (fs.exists(m.from)) await fs.move(m.from, `${m.from}.set-aside-${Date.now()}`);
    await fs.move(m.to, m.from);
  }
}

/**
 * Call at startup, before the database is opened. If the app stopped in the
 * middle of a restore's swap, puts the original data back; if it stopped
 * after a successful swap, removes the leftovers.
 */
export async function recoverInterruptedRestore(fs: BackupFileSystem): Promise<'none' | 'rolled-back' | 'cleaned'> {
  const area = folderUri(fs.documentRoot) + RESTORE_AREA;
  const { present, journal } = await loadJournal(fs, area + JOURNAL);
  if (!present) {
    if (fs.exists(area)) fs.remove(area);
    return 'none';
  }
  if (!journal) {
    // Unreadable journal: leave everything where it is rather than guess.
    return 'none';
  }
  if (journal.phase === 'swap') {
    const done = journal.moves.slice(0, journal.performed);
    // The rename after the last journal write may also have happened (renames are atomic).
    const next = journal.moves[journal.performed];
    if (next && !fs.exists(next.from) && fs.exists(next.to)) done.push(next);
    await rollBack(fs, done);
    fs.remove(area);
    return 'rolled-back';
  }
  fs.remove(area);
  return 'cleaned';
}

export type SafetyBackup = { uri: string; name: string; createdAt: number | null; size: number | null };

/** Pre-restore copies, newest first. */
export function listSafetyBackups(fs: BackupFileSystem): SafetyBackup[] {
  const dir = folderUri(fs.documentRoot) + SAFETY_FOLDER;
  return fs
    .list(dir)
    .filter((n) => n.startsWith(SAFETY_PREFIX) && n.endsWith('.emerald'))
    .sort()
    .reverse()
    .map((name) => {
      const m = /^before-restore-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z/.exec(name);
      const createdAt = m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : null;
      const uri = dir + encodeURIComponent(name);
      return { uri, name, createdAt: createdAt && !Number.isNaN(createdAt) ? createdAt : null, size: fs.size(uri) };
    });
}

function pruneSafetyBackups(fs: BackupFileSystem, keepUri: string): void {
  const all = listSafetyBackups(fs);
  for (const b of all.slice(SAFETY_KEEP)) if (b.uri !== keepUri) fs.remove(b.uri);
}

// ---------------------------------------------------------------------------
// Data export

/** Writes the human-readable export (CSV, JSON, Markdown) as a ZIP to `destUri`. */
export function writeDataExport(
  fs: BackupFileSystem,
  db: SqlDatabase,
  destUri: string,
  onProgress?: ProgressHandler,
  now = Date.now(),
): Promise<{ uri: string; files: number; bytes: number }> {
  return exclusive('an export', async () => {
    const report = reporter(onProgress);
    report('export', 'Collecting your data…');
    const files = await buildDataExport(db, now);
    const notes = await buildNotesExport(db);
    files.push(...notes.files);
    const root = folderUri(fs.documentRoot);
    // Pictures from notebook pages, copied next to the Markdown that shows them.
    const assets: ZipInput[] = [];
    for (const a of notes.assets) {
      const uri = resolveRelative(root, a.source);
      const size = fs.size(uri);
      if (size == null) continue;
      assets.push({ name: folder(now) + a.name, size, open: () => fs.openRead(uri), compress: !STORED_EXTENSIONS.test(a.name) });
    }
    const partial = `${destUri}.partial`;
    fs.remove(partial);
    const sink = fs.openWrite(partial);
    let bytes: number;
    try {
      bytes = await writeZip(
        sink,
        [...files.map((f): ZipInput => ({ name: folder(now) + f.name, bytes: strToU8(f.text), compress: true })), ...assets],
        { mtime: now, onProgress: (d, t) => report('export', 'Writing the export…', t ? d / t : 1) },
      );
    } catch (e) {
      sink.close();
      fs.remove(partial);
      throw e;
    }
    sink.close();
    fs.remove(destUri);
    await fs.move(partial, destUri);
    return { uri: destUri, files: files.length + assets.length, bytes };
  });
}

function folder(now: number): string {
  return `Emerald export ${stamp(now).slice(0, 10)}/`;
}
