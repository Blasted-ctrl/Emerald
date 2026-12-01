import * as SQLite from 'expo-sqlite';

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
}

let instance: ExpoSqlDatabase | null = null;
let opening: Promise<ExpoSqlDatabase> | null = null;

/**
 * Opens the database once, enables integrity features and applies pending
 * migrations. Safe to call repeatedly.
 */
export function openDatabase(): Promise<SqlDatabase> {
  if (instance) return Promise.resolve(instance);
  if (!opening) {
    opening = (async () => {
      const raw = await SQLite.openDatabaseAsync(DATABASE_NAME);
      // foreign_keys is per-connection and cannot change inside a transaction.
      await raw.execAsync('PRAGMA foreign_keys = ON;');
      await raw.execAsync('PRAGMA journal_mode = WAL;').catch(() => undefined);
      const db = new ExpoSqlDatabase(raw);
      await migrate(db);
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
  if (!instance) return;
  await instance.raw.closeAsync();
  instance = null;
  opening = null;
}
