import type { SqlDatabase } from '@/database/types';

/**
 * Thin platform seams. Backup, restore and export logic only talks to these,
 * so it runs unchanged in the app (expo-file-system and expo-sqlite) and in
 * Node tests (node:fs and node:sqlite).
 *
 * URIs are absolute `file://` URIs. Folder URIs always end with "/".
 */

/** Random-access reader over one file. */
export interface ByteSource {
  readonly size: number;
  /** Reads up to `length` bytes starting at `offset`. Returns fewer only at the end of the file. */
  read(offset: number, length: number): Promise<Uint8Array>;
  close(): void;
}

/** Sequential writer for one file. */
export interface ByteSink {
  write(bytes: Uint8Array): Promise<void>;
  close(): void;
}

export interface BackupFileSystem {
  /** The app's document directory, ending in "/". Every app file lives below it. */
  readonly documentRoot: string;
  /** A scratch directory (cleared by the OS when space runs low), ending in "/". */
  readonly cacheRoot: string;
  exists(uri: string): boolean;
  /** File size in bytes, or null when the file does not exist. */
  size(uri: string): number | null;
  openRead(uri: string): ByteSource;
  /** Creates (or truncates) the file and any missing parent folders. */
  openWrite(uri: string): ByteSink;
  /** Lowercase hex SHA-256 of the file's contents. */
  sha256(uri: string): Promise<string>;
  /**
   * Renames a file or folder. `to` must not exist; its parent folder is
   * created if needed. Within one volume this is a cheap, atomic rename.
   */
  move(from: string, to: string): Promise<void>;
  /** Deletes a file or folder (recursively). No-op when it does not exist. */
  remove(uri: string): void;
  makeDirectory(uri: string): void;
  /** Names of the entries directly inside a folder ([] when it does not exist). */
  list(folderUri: string): string[];
  /** Free bytes on the app's volume, or null when unknown. */
  availableSpace(): number | null;
}

export interface OpenedDatabase extends SqlDatabase {
  close(): Promise<void>;
}

/** Access to the live database file and the connection the app uses. */
export interface DatabaseHost {
  /** URI of the live database file. Its `-wal`, `-shm` and `-journal` companions sit next to it. */
  readonly mainDatabaseUri: string;
  /** Writes a consistent, single-file copy (no WAL) of the live database to `uri`. */
  snapshotTo(uri: string): Promise<void>;
  /** Opens a database file other than the live one (a snapshot or a staged restore). */
  openFile(uri: string): Promise<OpenedDatabase>;
  /** Checkpoints and closes the live connection so its files can be moved. */
  closeMain(): Promise<void>;
  /** Reopens the live database, running any pending migrations. */
  openMain(): Promise<void>;
}

export type BackupEnv = {
  fs: BackupFileSystem;
  host: DatabaseHost;
  appVersion: string;
  platform: string;
  now?: () => number;
};

export type ProgressStep =
  | 'snapshot'
  | 'scan'
  | 'archive'
  | 'safety'
  | 'verify'
  | 'extract'
  | 'prepare'
  | 'swap'
  | 'export'
  | 'share';

export type Progress = {
  step: ProgressStep;
  /** Short, human-readable status line for the UI. */
  message: string;
  /** 0..1 when known. */
  fraction?: number;
};

export type ProgressHandler = (p: Progress) => void;
