import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import { closeDatabase, DATABASE_NAME, openDatabase, withRawConnection } from '@/database/client';
import type { RunResult, SqlValue } from '@/database/types';

import { folderUri } from './paths';
import type { BackupEnv, BackupFileSystem, ByteSink, ByteSource, DatabaseHost, OpenedDatabase } from './types';

/** The adapters that connect the backup engine to expo-file-system, expo-sqlite, sharing and the document picker. */

export const backupSupported = Platform.OS === 'android' || Platform.OS === 'ios';

function trimSlash(uri: string): string {
  return uri.replace(/\/+$/, '');
}

function pathOf(uri: string): string {
  return decodeURIComponent(trimSlash(uri).replace(/^file:\/\//, ''));
}

function info(uri: string) {
  return Paths.info(trimSlash(uri));
}

function openRead(uri: string): ByteSource {
  const handle = new File(uri).open(FileMode.ReadOnly);
  const size = handle.size ?? 0;
  return {
    size,
    async read(offset, length) {
      handle.offset = offset;
      return handle.readBytes(length);
    },
    close: () => handle.close(),
  };
}

function openWrite(uri: string): ByteSink {
  const file = new File(uri);
  file.create({ intermediates: true, overwrite: true });
  const handle = file.open(FileMode.Truncate);
  let closed = false;
  return {
    // Awaited one at a time by the engine, so writes land in order.
    write: (bytes) => handle.writeBytes(bytes),
    close: () => {
      if (closed) return;
      closed = true;
      handle.close();
    },
  };
}

export const expoFileSystem: BackupFileSystem = {
  get documentRoot() {
    return folderUri(Paths.document.uri);
  },
  get cacheRoot() {
    return folderUri(Paths.cache.uri);
  },
  exists: (uri) => info(uri).exists,
  size(uri) {
    const i = info(uri);
    if (!i.exists || i.isDirectory) return null;
    return new File(uri).size ?? 0;
  },
  openRead,
  openWrite,
  sha256: async (uri) => (await new File(uri).digest('SHA-256')).toLowerCase(),
  async move(from, to) {
    const i = info(from);
    if (!i.exists) throw new Error(`Cannot move ${from}: it does not exist`);
    const target = trimSlash(to);
    const parent = target.slice(0, target.lastIndexOf('/') + 1);
    const parentDir = new Directory(parent);
    if (!parentDir.exists) parentDir.create({ intermediates: true, idempotent: true });
    if (info(target).exists) throw new Error(`Cannot move to ${target}: it already exists`);
    if (i.isDirectory) await new Directory(trimSlash(from)).move(new Directory(target));
    else await new File(trimSlash(from)).move(new File(target));
  },
  remove(uri) {
    const i = info(uri);
    if (!i.exists) return;
    if (i.isDirectory) new Directory(trimSlash(uri)).delete();
    else new File(trimSlash(uri)).delete();
  },
  makeDirectory(uri) {
    const dir = new Directory(trimSlash(uri));
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  },
  list(folder) {
    const dir = new Directory(trimSlash(folder));
    if (!dir.exists) return [];
    return dir.list().map((entry) => entry.name);
  },
  availableSpace() {
    try {
      const free = Paths.availableDiskSpace;
      return Number.isFinite(free) && free > 0 ? free : null;
    } catch {
      return null;
    }
  },
};

/** SqlDatabase over a separate expo-sqlite connection (a snapshot or a staged restore). */
class FileDatabase implements OpenedDatabase {
  constructor(private readonly raw: SQLite.SQLiteDatabase) {}
  execAsync(sql: string) {
    return this.raw.execAsync(sql);
  }
  runAsync(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
    return this.raw.runAsync(sql, params as SqlValue[]);
  }
  getAllAsync<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.raw.getAllAsync<T>(sql, params as SqlValue[]);
  }
  getFirstAsync<T>(sql: string, params: readonly SqlValue[] = []): Promise<T | null> {
    return this.raw.getFirstAsync<T>(sql, params as SqlValue[]);
  }
  transaction(task: () => Promise<void>): Promise<void> {
    return this.raw.withTransactionAsync(task);
  }
  close() {
    return this.raw.closeAsync();
  }
}

function splitUri(uri: string): { dir: string; name: string } {
  const path = pathOf(uri);
  const at = path.lastIndexOf('/');
  return { dir: path.slice(0, at), name: path.slice(at + 1) };
}

async function openFileDatabase(uri: string): Promise<SQLite.SQLiteDatabase> {
  const { dir, name } = splitUri(uri);
  return SQLite.openDatabaseAsync(name, { useNewConnection: true }, dir);
}

export const expoDatabaseHost: DatabaseHost = {
  get mainDatabaseUri() {
    // defaultDatabaseDirectory is a plain path such as /data/user/0/<package>/files/SQLite.
    const dir = String(SQLite.defaultDatabaseDirectory).replace(/\/+$/, '');
    return `file://${encodeURI(dir)}/${DATABASE_NAME}`;
  },
  async snapshotTo(uri) {
    expoFileSystem.remove(uri);
    const dest = await openFileDatabase(uri);
    try {
      // SQLite's online backup API copies a consistent snapshot, including
      // pages still in the WAL, while the app keeps its connection open.
      await withRawConnection((source) => SQLite.backupDatabaseAsync({ sourceDatabase: source, destDatabase: dest }));
      // One self-contained file: no -wal companion.
      await dest.execAsync('PRAGMA journal_mode = DELETE;');
    } finally {
      await dest.closeAsync();
    }
  },
  async openFile(uri) {
    return new FileDatabase(await openFileDatabase(uri));
  },
  closeMain: () => closeDatabase(),
  async openMain() {
    await openDatabase();
  },
};

export function backupEnv(): BackupEnv {
  return {
    fs: expoFileSystem,
    host: expoDatabaseHost,
    appVersion: Constants.expoConfig?.version ?? 'unknown',
    platform: `${Platform.OS} ${String(Platform.Version)}`,
  };
}

export async function shareFile(uri: string, dialogTitle: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  // On iOS a MIME type or UTI would rename ".emerald" to ".zip"; Android needs one to offer the right apps.
  await Sharing.shareAsync(uri, Platform.OS === 'android' ? { mimeType: 'application/zip', dialogTitle } : { dialogTitle });
}

/** Lets the user pick a backup file. Resolves its local (cache) URI, or null when cancelled. */
export async function pickBackupFile(): Promise<{ uri: string; name: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    // .emerald has no registered MIME type: allow anything and validate the contents instead.
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  return asset ? { uri: asset.uri, name: asset.name } : null;
}
