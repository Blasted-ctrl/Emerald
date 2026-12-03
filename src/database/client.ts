import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import { migrate } from './migrations';
import type { RunResult, SqlDatabase, SqlValue } from './types';

export const DATABASE_NAME = 'emerald.db';

/** Serialises transactions: SQLite cannot nest BEGIN on one connection. */
class Mutex {
  private tail: Promise<void> = Promise.resolve();
  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

class ExpoSqlDatabase implements SqlDatabase {
  private readonly txLock = new Mutex();
  constructor(readonly raw: SQLite.SQLiteDatabase) {}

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
    return this.txLock.run(() => this.raw.withTransactionAsync(task));
  }
  /** Runs `task` once no transaction is in progress, and holds others back until it finishes. */
  runExclusive<T>(task: () => Promise<T>): Promise<T> {
    return this.txLock.run(task);
  }
}

let instance: ExpoSqlDatabase | null = null;
let opening: Promise<ExpoSqlDatabase> | null = null;

/**
 * Opens the database once, enables integrity features and applies pending
 * migrations. Safe to call repeatedly.
 */
/**
 * In the browser preview the database file is locked by the previous page's
 * worker for a moment after a reload; retry briefly instead of failing.
 * On Android the first attempt succeeds or the error is real.
 */
async function openWithRetry() {
  const attempts = Platform.OS === 'web' ? 6 : 1;
  for (let i = 0; ; i++) {
    try {
      return await SQLite.openDatabaseAsync(DATABASE_NAME);
    } catch (e) {
      if (i >= attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
}

export function openDatabase(): Promise<SqlDatabase> {
  if (instance) return Promise.resolve(instance);
  if (!opening) {
    opening = (async () => {
      const raw = await openWithRetry();
      // foreign_keys is per-connection and cannot change inside a transaction.
      await raw.execAsync('PRAGMA foreign_keys = ON;');
      await raw.execAsync('PRAGMA journal_mode = WAL;').catch(() => undefined);
      const db = new ExpoSqlDatabase(raw);
      try {
        await migrate(db);
      } catch (e) {
        // Release the file so a retry (or a restore rolling back) starts clean.
        await raw.closeAsync().catch(() => undefined);
        throw e;
      }
      instance = db;
      return db;
    })();
    opening.catch(() => {
      opening = null;
    });
  }
  return opening;
}

/** Synchronous accessor for code that runs after the root layout opened the DB. */
export function db(): SqlDatabase {
  if (!instance) throw new Error('Database accessed before openDatabase() completed');
  return instance;
}

/** Closes the connection (used by restore, which replaces the file). */
export async function closeDatabase(): Promise<void> {
  const current = instance;
  if (!current) return;
  // New callers fail fast instead of using a connection that is closing.
  instance = null;
  opening = null;
  await current.runExclusive(async () => {
    // Fold the WAL into the main file so the database is one self-contained file.
    await current.raw.execAsync('PRAGMA wal_checkpoint(TRUNCATE);').catch(() => undefined);
    await current.raw.closeAsync();
  });
}

/**
 * The underlying expo-sqlite connection, for backup (SQLite's online backup
 * API needs it). Waits for any running transaction, so a snapshot never
 * starts halfway through one.
 */
export async function withRawConnection<T>(task: (raw: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  const current = instance ?? ((await openDatabase()) as ExpoSqlDatabase);
  return current.runExclusive(() => task(current.raw));
}
