/**
 * @jest-environment node
 */
import * as nfs from 'node:fs';

import { strToU8 } from 'fflate';

import { LATEST_SCHEMA_VERSION, migrate, MIGRATIONS } from '@/database/migrations';
import { settingsRepo } from '@/database/repositories/settings';
import {
  createBackup,
  inspectBackup,
  LAST_BACKUP_KEY,
  listSafetyBackups,
  recoverInterruptedRestore,
  restoreBackup,
} from '@/services/backup/engine';
import { DATABASE_ENTRY, MANIFEST_ENTRY } from '@/services/backup/manifest';
import { readZipDirectory, readZipEntry, writeZip } from '@/services/backup/zip';

import { createDevice, NodeFileDatabase, toPath } from './nodePlatform';
import { seed, T0 } from './seed';

type Device = Awaited<ReturnType<typeof createDevice>>;
const devices: Device[] = [];
async function device(name: string, options?: Parameters<typeof createDevice>[1]) {
  const d = await createDevice(name, options);
  devices.push(d);
  return d;
}
afterEach(() => {
  while (devices.length) devices.pop()!.cleanup();
});

const PDF = '%PDF-1.7\n' + 'x'.repeat(5000);
const JPG = new Uint8Array(3000).map((_, i) => (i * 31) & 0xff);

/** Tablet A: seeded data and its files. Returns the backup's URI. */
async function backupFromA() {
  const a = await device('a');
  await seed(a.host.db(), a.fs.documentRoot, 'A');
  a.writeFile('documents/d1.pdf', PDF);
  a.writeFile('flashcard-images/img1.jpg', JPG);
  a.writeFile('flashcard-images/orphan.jpg', 'not referenced');
  const dest = `${a.fs.cacheRoot}out/A.emerald`;
  const steps = new Set<string>();
  const result = await createBackup({ ...a.env, now: () => T0 }, dest, (p) => steps.add(p.step));
  expect(steps).toEqual(new Set(['snapshot', 'scan', 'archive']));
  return { a, uri: dest, result };
}

/** Tablet B: different install location and different data. */
async function deviceB(options?: Parameters<typeof createDevice>[1]) {
  const b = await device('b', options);
  const db = b.host.db();
  await db.runAsync("INSERT INTO courses (id, name, color, created_at, updated_at) VALUES ('cb', 'Organic Chemistry', '#000', 1, 1)");
  await db.runAsync(
    "INSERT INTO documents (id, title, file_name, file_path, mime_type, created_at, updated_at) VALUES ('db1', 'Lab manual', 'lab.pdf', 'documents/db1.pdf', 'application/pdf', 1, 1)",
  );
  b.writeFile('documents/db1.pdf', '%PDF lab manual');
  return b;
}

async function courseNames(d: Device) {
  return (await d.host.db().getAllAsync<{ name: string }>('SELECT name FROM courses ORDER BY name')).map((r) => r.name);
}

describe('createBackup', () => {
  it('writes a valid archive with the database and every referenced file, but no secrets', async () => {
    const { a, uri, result } = await backupFromA();
    expect(a.fs.exists(`${uri}.partial`)).toBe(false);
    const { manifest } = await inspectBackup(a.env, uri);
    expect(manifest.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(manifest.createdAt).toBe(new Date(T0).toISOString());
    expect(manifest.documentRoot).toBe(a.fs.documentRoot);
    expect(manifest.files.map((f) => [f.path, f.size])).toEqual([
      ['documents/d1.pdf', PDF.length],
      ['flashcard-images/img1.jpg', JPG.length],
    ]);
    expect(manifest.counts).toMatchObject({ courses: 1, documents: 1, flashcards: 1, settings: 1 });
    expect(result.manifest).toEqual(manifest);
    // The live database still has its setting; only the snapshot was cleaned.
    expect(await settingsRepo.getRaw(a.host.db(), 'ai.access_token')).toBe('should-never-leave');
    // The archived database has no secret-looking settings.
    const src = a.fs.openRead(uri);
    const dbEntry = (await readZipDirectory(src)).get(DATABASE_ENTRY)!;
    const archived = `${a.base}/archived.db`;
    nfs.writeFileSync(archived, await readZipEntry(src, dbEntry, 64 * 1024 * 1024));
    src.close();
    const adb = new NodeFileDatabase(archived);
    expect((await adb.getAllAsync<{ key: string }>('SELECT key FROM settings')).map((r) => r.key)).toEqual(['displayName']);
    await adb.close();
    // Snapshot work files are cleaned up.
    expect(a.fs.list(a.fs.cacheRoot)).toEqual(['out']);
  });

  it('records files the database refers to that are already gone', async () => {
    const a = await device('a');
    await seed(a.host.db(), a.fs.documentRoot);
    a.writeFile('documents/d1.pdf', PDF);
    const { manifest } = await createBackup(a.env, `${a.fs.cacheRoot}x.emerald`);
    expect(manifest.files.map((f) => f.path)).toEqual(['documents/d1.pdf']);
    expect(manifest.missingFiles).toEqual(['flashcard-images/img1.jpg']);
  });

  it('refuses when there is not enough free space and leaves nothing behind', async () => {
    const a = await device('a', { freeSpace: 1000 });
    await expect(createBackup(a.env, `${a.fs.cacheRoot}x.emerald`)).rejects.toThrow(/Not enough free space/);
    expect(a.fs.list(a.fs.cacheRoot)).toEqual([]);
  });
});

describe('restoreBackup', () => {
  it('replaces the data on another device, remaps file URIs and keeps an undo copy', async () => {
    const { uri } = await backupFromA();
    const b = await deviceB();
    const result = await restoreBackup({ ...b.env, now: () => T0 + 5000 }, uri);

    expect(await courseNames(b)).toEqual(['Linear Algebra A']);
    expect(b.readText('documents/d1.pdf')).toBe(PDF);
    expect(b.readBytes('flashcard-images/img1.jpg')).toEqual(JPG);
    expect(b.hasFile('documents/db1.pdf')).toBe(false);
    const card = await b.host.db().getFirstAsync<{ front_image: string }>('SELECT front_image FROM flashcards');
    expect(card?.front_image).toBe(`${b.fs.documentRoot}flashcard-images/img1.jpg`);
    expect(await settingsRepo.getRaw(b.host.db(), LAST_BACKUP_KEY)).toBe(T0);
    expect(await settingsRepo.getRaw(b.host.db(), 'ai.access_token')).toBeNull();
    expect(result.counts.courses).toBe(1);
    // Staging and the previous data are gone; the undo copy stays.
    expect(b.fs.exists(`${b.fs.documentRoot}.emerald-restore`)).toBe(false);
    const safety = listSafetyBackups(b.fs);
    expect(safety).toHaveLength(1);
    expect(safety[0]!.uri).toBe(result.safetyBackupUri);
    expect(safety[0]!.createdAt).toBe(T0 + 5000 - ((T0 + 5000) % 1000));

    // Undo: restoring the safety copy brings B's own data back.
    await restoreBackup({ ...b.env, now: () => T0 + 9000 }, result.safetyBackupUri);
    expect(await courseNames(b)).toEqual(['Organic Chemistry']);
    expect(b.readText('documents/db1.pdf')).toBe('%PDF lab manual');
    expect(b.hasFile('documents/d1.pdf')).toBe(false);
    expect(listSafetyBackups(b.fs)).toHaveLength(2);
  });

  it('migrates a backup with an older schema forward', async () => {
    // A tablet still on schema v2 makes a backup...
    const legacy = await device('legacy');
    await legacy.host.closeMain();
    nfs.rmSync(toPath(legacy.host.mainDatabaseUri));
    const old = new NodeFileDatabase(toPath(legacy.host.mainDatabaseUri));
    await migrate(old, MIGRATIONS.slice(0, 2));
    await old.runAsync("INSERT INTO courses (id, name, color, created_at, updated_at) VALUES ('c', 'History', '#111', 1, 1)");
    legacy.host.main = old;
    const dest = `${legacy.fs.cacheRoot}old.emerald`;
    await createBackup(legacy.env, dest);
    expect((await inspectBackup(legacy.env, dest)).manifest.schemaVersion).toBe(2);

    // ...and an up-to-date tablet restores it.
    const b = await deviceB();
    await restoreBackup(b.env, dest);
    const v = await b.host.db().getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(v?.user_version).toBe(LATEST_SCHEMA_VERSION);
    expect(await b.host.db().getFirstAsync("SELECT name FROM sqlite_master WHERE name = 'study_guides'")).not.toBeNull();
    expect(await courseNames(b)).toEqual(['History']);
  });

  it('rejects a damaged archive and leaves the data untouched', async () => {
    const { uri } = await backupFromA();
    const b = await deviceB();
    const zip = nfs.readFileSync(toPath(uri));
    const entries = await readZipDirectory(b.fs.openRead(uri));
    const pdf = entries.get('files/documents/d1.pdf')!;
    zip[pdf.localHeaderOffset + 30 + 'files/documents/d1.pdf'.length + 50] ^= 0x01;
    nfs.writeFileSync(toPath(uri), zip);

    await expect(restoreBackup(b.env, uri)).rejects.toThrow(/damaged/);
    expect(await courseNames(b)).toEqual(['Organic Chemistry']);
    expect(b.readText('documents/db1.pdf')).toBe('%PDF lab manual');
    expect(listSafetyBackups(b.fs)).toHaveLength(0);
    expect(b.fs.exists(`${b.fs.documentRoot}.emerald-restore`)).toBe(false);
  });

  it('rejects files that are not backups, and backups from a newer schema', async () => {
    const b = await deviceB();
    const notZip = `${b.fs.cacheRoot}notes.emerald`;
    nfs.writeFileSync(toPath(notZip), 'hello');
    await expect(restoreBackup(b.env, notZip)).rejects.toThrow(/not a valid backup/);

    const { uri, a } = await backupFromA();
    const { manifest } = await inspectBackup(a.env, uri);
    const newer = `${b.fs.cacheRoot}newer.emerald`;
    const sink = b.fs.openWrite(newer);
    await writeZip(sink, [
      { name: MANIFEST_ENTRY, bytes: strToU8(JSON.stringify({ ...manifest, schemaVersion: LATEST_SCHEMA_VERSION + 1 })) },
      { name: DATABASE_ENTRY, bytes: new Uint8Array(manifest.database.size) },
    ]);
    sink.close();
    await expect(restoreBackup(b.env, newer)).rejects.toThrow(/newer database/);
    expect(await courseNames(b)).toEqual(['Organic Chemistry']);
  });

  it('rolls back when the swap fails part-way', async () => {
    const { uri } = await backupFromA();
    // The safety backup itself performs one move (.partial -> final); fail a few renames into the swap.
    const b = await deviceB();
    // Moves before the swap: the safety backup's rename, then the journal. Then each swap rename is followed by a journal update.
    b.fs.options = { failAfterMoves: b.fs.moves + 1 + 1 + 2, failOnce: true };
    await expect(restoreBackup(b.env, uri)).rejects.toThrow(/left as it was/);
    expect(b.host.main).not.toBeNull();
    expect(await courseNames(b)).toEqual(['Organic Chemistry']);
    expect(b.readText('documents/db1.pdf')).toBe('%PDF lab manual');
    expect(b.hasFile('flashcard-images/img1.jpg')).toBe(false);
  });

  it('recovers at startup after the app died in the middle of the swap', async () => {
    const { uri } = await backupFromA();
    const b = await deviceB();
    // Every rename after the first few swap steps fails, including the rollback: like the process dying.
    b.fs.options.failAfterMoves = b.fs.moves + 1 + 1 + 3;
    await expect(restoreBackup(b.env, uri)).rejects.toThrow(/Restart Emerald/);
    expect(b.host.main).toBeNull();
    expect(b.fs.list(`${b.fs.documentRoot}.emerald-restore`)).toEqual(expect.arrayContaining(['journal.json.tmp']));

    // Next start: recovery runs before the database is opened.
    b.fs.options.failAfterMoves = undefined;
    expect(await recoverInterruptedRestore(b.fs)).toBe('rolled-back');
    await b.host.openMain();
    expect(await courseNames(b)).toEqual(['Organic Chemistry']);
    expect(b.readText('documents/db1.pdf')).toBe('%PDF lab manual');
    expect(b.fs.exists(`${b.fs.documentRoot}.emerald-restore`)).toBe(false);
    expect(await recoverInterruptedRestore(b.fs)).toBe('none');
  });
});
