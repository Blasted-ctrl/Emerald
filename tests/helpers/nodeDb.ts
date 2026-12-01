import { DatabaseSync } from 'node:sqlite';

import { migrate } from '@/database/migrations';
import type { RunResult, SqlDatabase, SqlValue } from '@/database/types';

/**
 * In-memory SQLite via Node's built-in `node:sqlite`, implementing the same
 * contract the app uses. Lets repository tests run the real SQL.
 */
export class NodeSqlDatabase implements SqlDatabase {
  readonly raw: DatabaseSync;
  private inTx = false;

  constructor() {
    this.raw = new DatabaseSync(':memory:');
    this.raw.exec('PRAGMA foreign_keys = ON;');
  }

  async execAsync(sql: string): Promise<void> {
    this.raw.exec(sql);
  }
  async runAsync(sql: string, params: readonly SqlValue[] = []): Promise<RunResult> {
    const r = this.raw.prepare(sql).run(...(params as SqlValue[]));
    return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }
  async getAllAsync<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.raw.prepare(sql).all(...(params as SqlValue[])) as T[];
  }
  async getFirstAsync<T>(sql: string, params: readonly SqlValue[] = []): Promise<T | null> {
    return (this.raw.prepare(sql).get(...(params as SqlValue[])) as T | undefined) ?? null;
  }
  async transaction(task: () => Promise<void>): Promise<void> {
    if (this.inTx) throw new Error('nested transaction');
    this.inTx = true;
    this.raw.exec('BEGIN');
    try {
      await task();
      this.raw.exec('COMMIT');
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    } finally {
      this.inTx = false;
    }
  }
}

export async function createTestDb(): Promise<NodeSqlDatabase> {
  const db = new NodeSqlDatabase();
  await migrate(db);
  return db;
}
