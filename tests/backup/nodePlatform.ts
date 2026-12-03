import { createHash } from 'node:crypto';
import * as nfs from 'node:fs';
import * as os from 'node:os';
import * as npath from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { migrate } from '@/database/migrations';
import type { RunResult, SqlValue } from '@/database/types';
import type { BackupFileSystem, ByteSink, ByteSource, DatabaseHost, OpenedDatabase } from '@/services/backup/types';

/** Node implementations of the backup platform seams, over a real temp folder and real SQLite files. */

export function toPath(uri: string): string {
  return fileURLToPath(uri.replace(/\/+$/, ''));
}

export function toUri(path: string, folder = false): string {
  const href = pathToFileURL(path).href.replace(/\/+$/, '');
  return folder ? `${href}/` : href;
}

export function tempDir(prefix: string): string {
  return nfs.mkdtempSync(npath.join(os.tmpdir(), `emerald-${prefix}-`));
}

export type NodeFsOptions = {
  /** Throw from `move` once this many moves have succeeded (simulates a crash or I/O failure). */
  failAfterMoves?: number;
  /** Fail only that one move (an I/O error) instead of every later one (a crash). */
  failOnce?: boolean;
  freeSpace?: number | null;
};

export class NodeFileSystem implements BackupFileSystem {
  readonly documentRoot: string;
  readonly cacheRoot: string;
  moves = 0;
  constructor(
    docDir: string,
    cacheDir: string,
    public options: NodeFsOptions = {},
  ) {
    nfs.mkdirSync(docDir, { recursive: true });
    nfs.mkdirSync(cacheDir, { recursive: true });
    this.documentRoot = toUri(docDir, true);
    this.cacheRoot = toUri(cacheDir, true);
  }
  exists(uri: string) {
    return nfs.existsSync(toPath(uri));
  }
  size(uri: string) {
    try {
      const s = nfs.statSync(toPath(uri));
      return s.isFile() ? s.size : null;
    } catch {
      return null;
    }
  }
  openRead(uri: string): ByteSource {
    const fd = nfs.openSync(toPath(uri), 'r');
    const size = nfs.fstatSync(fd).size;
    return {
      size,
      read: async (offset, length) => {
        const buf = new Uint8Array(Math.max(0, Math.min(length, size - offset)));
        const n = buf.length ? nfs.readSync(fd, buf, 0, buf.length, offset) : 0;
        return buf.subarray(0, n);
      },
      close: () => nfs.closeSync(fd),
    };
  }
  openWrite(uri: string): ByteSink {
    const p = toPath(uri);
    nfs.mkdirSync(npath.dirname(p), { recursive: true });
    const fd = nfs.openSync(p, 'w');
    let closed = false;
    return {
      write: async (bytes) => {
        nfs.writeSync(fd, bytes);
      },
      close: () => {
        if (!closed) nfs.closeSync(fd);
        closed = true;
      },
    };
  }
  async sha256(uri: string) {
    return createHash('sha256').update(nfs.readFileSync(toPath(uri))).digest('hex');
  }
  async move(from: string, to: string) {
    if (this.options.failAfterMoves != null && this.moves >= this.options.failAfterMoves) {
      if (this.options.failOnce) this.options = { ...this.options, failAfterMoves: undefined };
      throw new Error('simulated failure');
    }
    const target = toPath(to);
    if (nfs.existsSync(target)) throw new Error(`exists: ${target}`);
    nfs.mkdirSync(npath.dirname(target), { recursive: true });
    nfs.renameSync(toPath(from), target);
    this.moves++;
  }
  remove(uri: string) {
    nfs.rmSync(toPath(uri), { recursive: true, force: true });
  }
  makeDirectory(uri: string) {
    nfs.mkdirSync(toPath(uri), { recursive: true });
  }
  list(folder: string) {
    try {
      return nfs.readdirSync(toPath(folder));
    } catch {
      return [];
    }
  }
  availableSpace() {
    return this.options.freeSpace ?? null;
  }
}

export class NodeFileDatabase implements OpenedDatabase {
  readonly raw: DatabaseSync;
  private inTx = false;
  constructor(path: string) {
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA foreign_keys = ON;');
  }
  async execAsync(sql: string) {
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
  async transaction(task: () => Promise<void>) {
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
  async close() {
    this.raw.close();
  }
}

/** Plays the role of src/database/client.ts: one live connection to a WAL database file. */
export class NodeDatabaseHost implements DatabaseHost {
  main: NodeFileDatabase | null = null;
  constructor(readonly mainDatabaseUri: string) {}
  db(): NodeFileDatabase {
    if (!this.main) throw new Error('main database is closed');
    return this.main;
  }
  async openMain() {
    if (this.main) return;
    nfs.mkdirSync(npath.dirname(toPath(this.mainDatabaseUri)), { recursive: true });
    const db = new NodeFileDatabase(toPath(this.mainDatabaseUri));
    db.raw.exec('PRAGMA journal_mode = WAL;');
    await migrate(db);
    this.main = db;
  }
  async closeMain() {
    if (!this.main) return;
    this.main.raw.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    this.main.raw.close();
    this.main = null;
  }
  async snapshotTo(uri: string) {
    const path = toPath(uri);
    nfs.rmSync(path, { force: true });
    this.db().raw.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  }
  async openFile(uri: string) {
    return new NodeFileDatabase(toPath(uri));
  }
}

/** A simulated device: its own document folder, cache and live database. */
export async function createDevice(name: string, options: NodeFsOptions = {}) {
  const base = tempDir(name);
  const fs = new NodeFileSystem(npath.join(base, 'files'), npath.join(base, 'cache'), options);
  const host = new NodeDatabaseHost(toUri(npath.join(base, 'files', 'SQLite', 'emerald.db')));
  await host.openMain();
  return {
    base,
    fs,
    host,
    env: { fs, host, appVersion: '0.3.0-test', platform: 'node' },
    writeFile(rel: string, content: string | Uint8Array) {
      const p = npath.join(base, 'files', ...rel.split('/'));
      nfs.mkdirSync(npath.dirname(p), { recursive: true });
      nfs.writeFileSync(p, content);
    },
    readBytes(rel: string): Uint8Array {
      return new Uint8Array(nfs.readFileSync(npath.join(base, 'files', ...rel.split('/'))));
    },
    readText(rel: string): string {
      return new TextDecoder().decode(nfs.readFileSync(npath.join(base, 'files', ...rel.split('/'))));
    },
    hasFile(rel: string): boolean {
      return nfs.existsSync(npath.join(base, 'files', ...rel.split('/')));
    },
    cleanup() {
      try {
        host.main?.raw.close();
      } catch {
        // already closed
      }
      nfs.rmSync(base, { recursive: true, force: true });
    },
  };
}
