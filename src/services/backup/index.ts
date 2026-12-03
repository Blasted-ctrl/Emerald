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
import { folderUri } from './paths';
import type { ProgressHandler } from './types';

export { backupSupported } from './expoPlatform';
export { describeCounts, formatBytes, totalFileBytes, type BackupManifest } from './manifest';
export type { BackupInfo, RestoreResult, SafetyBackup } from './engine';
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
