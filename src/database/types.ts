/**
 * Minimal database contract used by migrations and repositories.
 *
 * The app implements it with expo-sqlite; tests implement it with Node's
 * built-in `node:sqlite`. Keeping repositories on this interface means the
 * real SQL is exercised in unit tests without a device.
 */
export type SqlValue = string | number | null | Uint8Array;

export type RunResult = { lastInsertRowId: number; changes: number };

export interface SqlDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: readonly SqlValue[]): Promise<RunResult>;
  getAllAsync<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: readonly SqlValue[]): Promise<T | null>;
  /** Runs `task` atomically; rolls back if it throws. */
  transaction(task: () => Promise<void>): Promise<void>;
}
