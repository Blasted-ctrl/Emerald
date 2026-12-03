import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';

import {
  backupFileName,
  createBackup,
  inspectBackup,
  LAST_BACKUP_KEY,
  listSafetyBackups,
  recoverInterruptedRestore,
  restoreBackup,
  writeDataExport,
  type BackupInfo,
  type RestoreResult,
  type SafetyBackup,
} from './engine';
import { backupEnv, backupSupported, expoFileSystem, pickBackupFile, shareFile } from './expoPlatform';
import {
  autoBackupBytes,
  createAutoSnapshot,
  listAutoSnapshots,
  materializeSnapshot,
  restoreAutoSnapshot,
  type AutoSnapshot,
  type AutoSnapshotResult,
} from './incremental';
import { folderUri } from './paths';
import { previewBackup, type BackupPreview } from './preview';
import { isBackupDue, parseSchedule, SCHEDULE_KEY, type BackupSchedule } from './schedule';
import type { ProgressHandler } from './types';

export { backupSupported } from './expoPlatform';
export { describeCounts, formatBytes, totalFileBytes, type BackupManifest } from './manifest';
export type { BackupInfo, RestoreResult, SafetyBackup } from './engine';
export type { AutoSnapshot } from './incremental';
export type { BackupPreview, PreviewRow, PreviewSample } from './preview';
export { DEFAULT_SCHEDULE, MAX_KEEP, MIN_KEEP, nextBackupAt, type BackupFrequency, type BackupSchedule } from './schedule';
export type { Progress, ProgressHandler } from './types';

/** Outgoing archives are written here, then handed to the share sheet. */
const OUTBOX = 'emerald-outbox/';

function outbox(): string {
  const dir = folderUri(expoFileSystem.cacheRoot) + OUTBOX;
  // Only the newest archive is kept; it exists to be shared.
  expoFileSystem.remove(dir);
  expoFileSystem.makeDirectory(dir);
  return dir;
}

function requireSupport(): void {
  if (!backupSupported) throw new Error('Backups need the Emerald app on Android or iOS.');
}

export async function getLastBackupTime(): Promise<number | null> {
  const v = await settingsRepo.getRaw<number>(db(), LAST_BACKUP_KEY);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Makes a full backup and opens the share sheet so the user can save it to
 * Google Drive, Files, a USB stick or another app. The last-backup time is
 * recorded once the share sheet closes without an error.
 */
export async function backUpNow(onProgress?: ProgressHandler): Promise<{ bytes: number; files: number }> {
  requireSupport();
  const now = Date.now();
  const dest = outbox() + backupFileName(now);
  const result = await createBackup({ ...backupEnv(), now: () => now }, dest, onProgress);
  onProgress?.({ step: 'share', message: 'Choose where to save the backup…' });
  await shareFile(result.uri, 'Save your Emerald backup');
  await settingsRepo.setRaw(db(), LAST_BACKUP_KEY, now);
  return { bytes: result.bytes, files: result.manifest.files.length };
}

export type ChosenBackup = BackupInfo & { uri: string; name: string };

/** Picks a `.emerald` file and validates it. Resolves null when the user cancels. */
export async function chooseBackupFile(): Promise<ChosenBackup | null> {
  requireSupport();
  const picked = await pickBackupFile();
  if (!picked) return null;
  const info = await inspectBackup(backupEnv(), picked.uri);
  return { ...info, uri: picked.uri, name: picked.name };
}

export async function inspectBackupFile(uri: string): Promise<BackupInfo> {
  return inspectBackup(backupEnv(), uri);
}

/** Replaces all data with the backup. Call only after the user confirmed. */
export async function restoreFromBackup(uri: string, onProgress?: ProgressHandler): Promise<RestoreResult> {
  requireSupport();
  return restoreBackup(backupEnv(), uri, onProgress);
}

/** Copies of the data saved automatically before each restore, newest first. */
export function safetyBackups(): SafetyBackup[] {
  if (!backupSupported) return [];
  return listSafetyBackups(expoFileSystem);
}

/** Counts in a backup next to the data on the device now, plus a few titles from the backup. */
export async function previewBackupFile(uri: string): Promise<BackupPreview> {
  requireSupport();
  return previewBackup(backupEnv(), uri, db());
}

// ---- Automatic (scheduled, incremental) backups ----------------------------

export async function getBackupSchedule(): Promise<BackupSchedule> {
  return parseSchedule(await settingsRepo.getRaw<unknown>(db(), SCHEDULE_KEY));
}

export async function setBackupSchedule(schedule: BackupSchedule): Promise<void> {
  await settingsRepo.setRaw(db(), SCHEDULE_KEY, parseSchedule(schedule));
}

/** Automatic snapshots on this device, newest first, and the space they take together. */
export async function autoBackups(): Promise<{ snapshots: AutoSnapshot[]; bytes: number }> {
  if (!backupSupported) return { snapshots: [], bytes: 0 };
  return { snapshots: await listAutoSnapshots(expoFileSystem), bytes: autoBackupBytes(expoFileSystem) };
}

/** Makes an automatic snapshot now, whatever the schedule says. */
export async function snapshotNow(onProgress?: ProgressHandler): Promise<AutoSnapshotResult> {
  requireSupport();
  const schedule = await getBackupSchedule();
  return createAutoSnapshot(backupEnv(), schedule.keep, onProgress);
}

/**
 * Makes an automatic snapshot if the schedule says one is due. Never throws
 * (it runs unattended); a busy backup engine or a full disk just means the
 * next check tries again.
 */
export async function runScheduledBackupIfDue(now = Date.now()): Promise<AutoSnapshotResult | null> {
  if (!backupSupported) return null;
  try {
    const schedule = await getBackupSchedule();
    if (schedule.frequency === 'off') return null;
    const last = (await listAutoSnapshots(expoFileSystem))[0]?.createdAt ?? null;
    if (!isBackupDue(schedule, last, now)) return null;
    return await createAutoSnapshot(backupEnv(), schedule.keep);
  } catch (e) {
    console.warn('[backup] automatic backup skipped', e);
    return null;
  }
}

/** Replaces all data with an automatic snapshot. Call only after the user confirmed. */
export async function restoreFromAutoBackup(id: string, onProgress?: ProgressHandler): Promise<RestoreResult> {
  requireSupport();
  return restoreAutoSnapshot(backupEnv(), id, onProgress);
}

/** Packs an automatic snapshot into a normal backup file and opens the share sheet. */
export async function shareAutoBackup(snapshot: AutoSnapshot, onProgress?: ProgressHandler): Promise<void> {
  requireSupport();
  const dest = outbox() + backupFileName(snapshot.createdAt);
  await materializeSnapshot(expoFileSystem, snapshot.id, dest, onProgress);
  onProgress?.({ step: 'share', message: 'Choose where to save the backup…' });
  await shareFile(dest, 'Save your Emerald backup');
}

/** Writes the human-readable export and opens the share sheet. */
export async function exportMyData(onProgress?: ProgressHandler): Promise<{ files: number; bytes: number }> {
  requireSupport();
  const now = Date.now();
  const dest = `${outbox()}Emerald data ${new Date(now).toISOString().slice(0, 10)}.zip`;
  const result = await writeDataExport(expoFileSystem, db(), dest, onProgress, now);
  onProgress?.({ step: 'share', message: 'Choose where to save the export…' });
  await shareFile(result.uri, 'Save your Emerald data');
  return { files: result.files, bytes: result.bytes };
}

/**
 * Must run at startup before `openDatabase()`: finishes or undoes a restore
 * that was interrupted (app killed, battery died) while files were being
 * swapped. Never throws; returns what it did.
 */
export async function recoverInterruptedRestoreAtStartup(): Promise<'none' | 'rolled-back' | 'cleaned' | 'failed'> {
  if (!backupSupported) return 'none';
  try {
    return await recoverInterruptedRestore(expoFileSystem);
  } catch (e) {
    console.warn('[backup] could not recover an interrupted restore', e);
    return 'failed';
  }
}
