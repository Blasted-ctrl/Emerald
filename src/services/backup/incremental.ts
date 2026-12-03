import { strToU8 } from 'fflate';

import { getSchemaVersion } from '@/database/migrations';

import { findFileReferences, integrityProblem, stripSecrets, tableCounts } from './dbScan';
import {
  exclusive,
  inspectBackup,
  readText,
  reporter,
  restoreBackup,
  STORED_EXTENSIONS,
  writeText,
  type RestoreResult,
} from './engine';
import {
  BackupValidationError,
  buildManifest,
  DATABASE_ENTRY,
  fileEntryName,
  formatBytes,
  MANIFEST_ENTRY,
  validateManifest,
  type BackupManifest,
  type ManifestFile,
} from './manifest';
import { folderUri, resolveRelative } from './paths';
import type { BackupEnv, BackupFileSystem, ProgressHandler } from './types';
import { writeZip, type ZipInput } from './zip';

/**
 * Automatic backups kept on the device, stored incrementally.
 *
 * Every file is stored once, named by its SHA-256 (`blobs/<hash>`), and each
 * snapshot is a manifest (`snapshots/<time>.json`, the same format as a full
 * backup's manifest.json) that lists which blobs it needs. A new snapshot
 * only copies files that are new or changed, so ten daily snapshots of a
 * library of PDFs cost roughly one copy of the PDFs plus ten databases.
 * Blobs no remaining snapshot refers to are deleted when old snapshots are.
 *
 * The folder lives under `backups/`, which backup and restore never treat as
 * user files, so snapshots survive a restore and are never nested in a backup.
 * They protect against mistakes and bad restores, not against losing the
 * device: the full backup (shared off the device) is still the real backup.
 */
export const AUTO_FOLDER = 'backups/auto/';
const BLOBS = 'blobs/';
const SNAPSHOTS = 'snapshots/';
const COPY_CHUNK = 1024 * 1024;

export type AutoSnapshot = {
  /** File name of the snapshot's manifest; pass it back to restore or materialize. */
  id: string;
  createdAt: number;
  manifest: BackupManifest;
};

export type AutoSnapshotResult = AutoSnapshot & {
  /** Bytes this snapshot added to the device (new or changed files plus the database). */
  addedBytes: number;
  /** Files that were already stored by an earlier snapshot. */
  reusedFiles: number;
  /** Snapshots removed because more than `keep` exist. */
  pruned: number;
};

function autoRoot(fs: BackupFileSystem): string {
  return folderUri(fs.documentRoot) + AUTO_FOLDER;
}

function blobUri(fs: BackupFileSystem, sha256: string): string {
  return `${autoRoot(fs)}${BLOBS}${sha256}`;
}

function snapshotUri(fs: BackupFileSystem, id: string): string {
  return `${autoRoot(fs)}${SNAPSHOTS}${encodeURIComponent(id)}`;
}

const SNAPSHOT_NAME = /^\d{15}\.json$/;
const BLOB_NAME = /^[0-9a-f]{64}$/;

/** Copies a file through a `.partial` name, so a blob is either complete or absent. */
async function copyFile(fs: BackupFileSystem, from: string, to: string): Promise<void> {
  const partial = `${to}.partial`;
  fs.remove(partial);
  const src = fs.openRead(from);
  const sink = fs.openWrite(partial);
  try {
    for (let offset = 0; offset < src.size; offset += COPY_CHUNK) {
      await sink.write(await src.read(offset, Math.min(COPY_CHUNK, src.size - offset)));
    }
  } catch (e) {
    sink.close();
    src.close();
    fs.remove(partial);
    throw e;
  }
  sink.close();
  src.close();
  await fs.move(partial, to);
}

/** Automatic snapshots on this device, newest first. Unreadable ones are skipped. */
export async function listAutoSnapshots(fs: BackupFileSystem): Promise<AutoSnapshot[]> {
  const dir = `${autoRoot(fs)}${SNAPSHOTS}`;
  const names = fs
    .list(dir)
    .filter((n) => SNAPSHOT_NAME.test(n))
    .sort()
    .reverse();
  const out: AutoSnapshot[] = [];
  for (const id of names) {
    try {
      const manifest = validateManifest(JSON.parse(await readText(fs, snapshotUri(fs, id))));
      out.push({ id, createdAt: Date.parse(manifest.createdAt) || 0, manifest });
    } catch {
      // A damaged manifest is ignored here and removed by the next prune.
    }
  }
  return out;
}

/** Time of the newest automatic snapshot, or null when there is none. */
export async function lastAutoSnapshotTime(fs: BackupFileSystem): Promise<number | null> {
  return (await listAutoSnapshots(fs))[0]?.createdAt ?? null;
}

/**
 * Keeps the newest `keep` snapshots and deletes blobs nothing refers to any
 * more (including leftovers from an interrupted snapshot). Returns how many
 * snapshots were removed.
 */
export async function pruneAutoSnapshots(fs: BackupFileSystem, keep: number): Promise<number> {
  const dir = `${autoRoot(fs)}${SNAPSHOTS}`;
  const all = fs.list(dir).sort().reverse();
  const valid = await listAutoSnapshots(fs);
  const kept = valid.slice(0, Math.max(1, keep));
  const keptIds = new Set(kept.map((s) => s.id));
  let removed = 0;
  for (const name of all) {
    if (keptIds.has(name)) continue;
    fs.remove(`${dir}${encodeURIComponent(name)}`);
    if (SNAPSHOT_NAME.test(name)) removed++;
  }
  const referenced = new Set<string>();
  for (const s of kept) {
    referenced.add(s.manifest.database.sha256);
    for (const f of s.manifest.files) referenced.add(f.sha256);
  }
  const blobs = `${autoRoot(fs)}${BLOBS}`;
  for (const name of fs.list(blobs)) {
    if (!BLOB_NAME.test(name) || !referenced.has(name)) fs.remove(`${blobs}${name}`);
  }
  return removed;
}

/** Makes an automatic snapshot, then prunes to `keep`. */
export function createAutoSnapshot(env: BackupEnv, keep: number, onProgress?: ProgressHandler): Promise<AutoSnapshotResult> {
  return exclusive('an automatic backup', () => createAutoSnapshotUnlocked(env, keep, onProgress));
}

async function createAutoSnapshotUnlocked(env: BackupEnv, keep: number, onProgress?: ProgressHandler): Promise<AutoSnapshotResult> {
  const { fs, host } = env;
  const report = reporter(onProgress);
  const now = env.now?.() ?? Date.now();
  const root = folderUri(fs.documentRoot);
  const work = `${folderUri(fs.cacheRoot)}emerald-auto-${now}/`;
  const snapshot = `${work}emerald.db`;
  fs.remove(work);
  fs.makeDirectory(work);
  fs.makeDirectory(`${autoRoot(fs)}${BLOBS}`);
  fs.makeDirectory(`${autoRoot(fs)}${SNAPSHOTS}`);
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
    const previous = (await listAutoSnapshots(fs))[0];
    const before = new Map((previous?.manifest.files ?? []).map((f) => [f.path, f]));
    const files: ManifestFile[] = [];
    const missing: string[] = [];
    const toCopy: ManifestFile[] = [];
    let reusedFiles = 0;
    const candidates = [...refs.paths].sort();
    for (let i = 0; i < candidates.length; i++) {
      const rel = candidates[i]!;
      const uri = resolveRelative(root, rel);
      const size = fs.size(uri);
      if (size == null) {
        if (refs.required.has(rel)) missing.push(rel);
        continue;
      }
      // App files are written once under fresh ids, so an unchanged path and
      // size means unchanged contents; hashing every PDF daily would be slow.
      const prev = before.get(rel);
      const sha256 =
        prev && prev.size === size && fs.size(blobUri(fs, prev.sha256)) === size ? prev.sha256 : await fs.sha256(uri);
      const entry = { path: rel, size, sha256 };
      files.push(entry);
      if (fs.size(blobUri(fs, sha256)) === size) reusedFiles++;
      else if (!toCopy.some((f) => f.sha256 === sha256)) toCopy.push(entry);
      report('scan', `Checking your files (${i + 1} of ${candidates.length})…`, (i + 1) / candidates.length);
    }

    const dbSize = fs.size(snapshot);
    if (!dbSize) throw new Error('The database copy is empty.');
    const dbSha = await fs.sha256(snapshot);
    const copyBytes = toCopy.reduce((n, f) => n + f.size, 0);
    const free = fs.availableSpace();
    const needed = dbSize + copyBytes + 4 * 1024 * 1024;
    if (free != null && free < needed)
      throw new Error(`Not enough free space for an automatic backup: it needs about ${formatBytes(needed)}, and ${formatBytes(free)} is free.`);

    let addedBytes = 0;
    for (let i = 0; i < toCopy.length; i++) {
      const f = toCopy[i]!;
      await copyFile(fs, resolveRelative(root, f.path), blobUri(fs, f.sha256));
      addedBytes += f.size;
      report('archive', `Saving new files (${i + 1} of ${toCopy.length})…`, (i + 1) / toCopy.length);
    }
    if (fs.size(blobUri(fs, dbSha)) !== dbSize) {
      fs.remove(blobUri(fs, dbSha));
      await fs.move(snapshot, blobUri(fs, dbSha));
      addedBytes += dbSize;
    }

    const manifest = buildManifest({
      appVersion: env.appVersion,
      schemaVersion,
      createdAt: now,
      platform: env.platform,
      documentRoot: root,
      database: { size: dbSize, sha256: dbSha },
      counts,
      files,
      missingFiles: missing,
    });
    let id = `${String(now).padStart(15, '0')}.json`;
    for (let n = now + 1; fs.exists(snapshotUri(fs, id)); n++) id = `${String(n).padStart(15, '0')}.json`;
    const partial = `${snapshotUri(fs, id)}.partial`;
    await writeText(fs, partial, JSON.stringify(manifest));
    await fs.move(partial, snapshotUri(fs, id));
    const pruned = await pruneAutoSnapshots(fs, keep);
    return { id, createdAt: now, manifest, addedBytes, reusedFiles, pruned };
  } finally {
    fs.remove(work);
  }
}

/**
 * Builds a regular `.emerald` archive from a snapshot, so the normal restore
 * (with all of its checks and its undo point) can use it, or it can be shared.
 */
export function materializeSnapshot(
  fs: BackupFileSystem,
  id: string,
  destUri: string,
  onProgress?: ProgressHandler,
): Promise<{ uri: string; manifest: BackupManifest; bytes: number }> {
  return exclusive('preparing a backup', () => materializeUnlocked(fs, id, destUri, onProgress));
}

async function materializeUnlocked(fs: BackupFileSystem, id: string, destUri: string, onProgress?: ProgressHandler) {
  const report = reporter(onProgress);
  if (!SNAPSHOT_NAME.test(id)) throw new BackupValidationError('That automatic backup does not exist.');
  let manifest: BackupManifest;
  try {
    manifest = validateManifest(JSON.parse(await readText(fs, snapshotUri(fs, id))));
  } catch (e) {
    if (e instanceof BackupValidationError) throw e;
    throw new BackupValidationError('That automatic backup cannot be read.');
  }
  const need = [{ sha256: manifest.database.sha256, size: manifest.database.size }, ...manifest.files];
  for (const b of need) {
    if (fs.size(blobUri(fs, b.sha256)) !== b.size)
      throw new BackupValidationError('This automatic backup is incomplete: some of its files are missing.');
  }
  const inputs: ZipInput[] = [
    { name: MANIFEST_ENTRY, bytes: strToU8(JSON.stringify(manifest, null, 2)), compress: true },
    { name: DATABASE_ENTRY, size: manifest.database.size, open: () => fs.openRead(blobUri(fs, manifest.database.sha256)), compress: true },
    ...manifest.files.map(
      (f): ZipInput => ({
        name: fileEntryName(f.path),
        size: f.size,
        open: () => fs.openRead(blobUri(fs, f.sha256)),
        compress: !STORED_EXTENSIONS.test(f.path),
      }),
    ),
  ];
  const partial = `${destUri}.partial`;
  fs.remove(partial);
  const sink = fs.openWrite(partial);
  let bytes: number;
  try {
    bytes = await writeZip(sink, inputs, {
      mtime: Date.parse(manifest.createdAt) || Date.now(),
      onProgress: (done, total) => report('archive', `Preparing ${formatBytes(done)} of ${formatBytes(total)}…`, total ? done / total : 1),
    });
  } catch (e) {
    sink.close();
    fs.remove(partial);
    throw e;
  }
  sink.close();
  await inspectBackup({ fs }, partial);
  fs.remove(destUri);
  await fs.move(partial, destUri);
  return { uri: destUri, manifest, bytes };
}

/** Restores an automatic snapshot through the normal restore (which first saves an undo point). */
export async function restoreAutoSnapshot(env: BackupEnv, id: string, onProgress?: ProgressHandler): Promise<RestoreResult> {
  const work = `${folderUri(env.fs.cacheRoot)}emerald-auto-restore/`;
  env.fs.remove(work);
  env.fs.makeDirectory(work);
  try {
    const { uri } = await materializeSnapshot(env.fs, id, `${work}snapshot.emerald`, onProgress);
    return await restoreBackup(env, uri, onProgress);
  } finally {
    env.fs.remove(work);
  }
}

/** Bytes the automatic backups take on the device. */
export function autoBackupBytes(fs: BackupFileSystem): number {
  const blobs = `${autoRoot(fs)}${BLOBS}`;
  let total = 0;
  for (const name of fs.list(blobs)) total += fs.size(`${blobs}${name}`) ?? 0;
  return total;
}
