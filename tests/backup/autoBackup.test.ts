/**
 * @jest-environment node
 */
import * as nfs from 'node:fs';

import { strFromU8, unzipSync } from 'fflate';

import { inkRepo } from '@/database/repositories/ink';
import { notebooksRepo } from '@/database/repositories/notebooks';
import type { SqlDatabase } from '@/database/types';
import { createBackup, restoreBackup, writeDataExport } from '@/services/backup/engine';
import {
  autoBackupBytes,
  createAutoSnapshot,
  listAutoSnapshots,
  materializeSnapshot,
  pruneAutoSnapshots,
  restoreAutoSnapshot,
} from '@/services/backup/incremental';
import { previewBackup } from '@/services/backup/preview';
import { DEFAULT_SCHEDULE, isBackupDue, nextBackupAt, parseSchedule } from '@/services/backup/schedule';

import { createDevice, toPath } from './nodePlatform';
import { seed, T0 } from './seed';

type Device = Awaited<ReturnType<typeof createDevice>>;
const devices: Device[] = [];
async function device(name: string) {
  const d = await createDevice(name);
  devices.push(d);
  return d;
}
afterEach(() => {
  while (devices.length) devices.pop()!.cleanup();
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PDF = '%PDF-1.7\n' + 'x'.repeat(5000);
const JPG = new Uint8Array(3000).map((_, i) => (i * 31) & 0xff);
const PHOTO = new Uint8Array(4000).map((_, i) => (i * 17) & 0xff);

/** A notebook page with a picture on it, as the editor stores one. */
async function notebookWithImage(db: SqlDatabase, title = 'Cell biology', imageId = 'img1') {
  const id = await notebooksRepo.create(db, { title, courseId: null, paperTemplate: 'lined' });
  const [page] = await notebooksRepo.listPages(db, id);
  await inkRepo.upsertImage(db, { kind: 'notebook', pageId: page!.id }, {
    id: imageId,
    kind: 'image',
    file: 'notebook-images/photo1.jpg',
    x: 100,
    y: 100,
    width: 400,
    height: 300,
    rotation: 0,
    z: 1,
  });
  return id;
}

async function seeded(name: string) {
  const d = await device(name);
  await seed(d.host.db(), d.fs.documentRoot, 'A');
  d.writeFile('documents/d1.pdf', PDF);
  d.writeFile('flashcard-images/img1.jpg', JPG);
  d.writeFile('notebook-images/photo1.jpg', PHOTO);
  await notebookWithImage(d.host.db());
  return d;
}

function blobCount(d: Device): number {
  const dir = toPath(`${d.fs.documentRoot}backups/auto/blobs/`);
  return nfs.existsSync(dir) ? nfs.readdirSync(dir).length : 0;
}

describe('backup schedule', () => {
  it('is never due when off', () => {
    expect(isBackupDue({ frequency: 'off', keep: 5 }, null, T0)).toBe(false);
    expect(nextBackupAt({ frequency: 'off', keep: 5 }, T0 - 30 * DAY, T0)).toBeNull();
  });

  it('is due straight away when there is no automatic backup yet', () => {
    expect(isBackupDue({ frequency: 'daily', keep: 5 }, null, T0)).toBe(true);
    expect(isBackupDue({ frequency: 'weekly', keep: 5 }, null, T0)).toBe(true);
  });

  it('runs daily and weekly with a little slack so the time of day does not creep', () => {
    const daily = { frequency: 'daily' as const, keep: 5 };
    expect(isBackupDue(daily, T0, T0 + 12 * HOUR)).toBe(false);
    expect(isBackupDue(daily, T0, T0 + 23 * HOUR)).toBe(true);
    expect(isBackupDue(daily, T0, T0 + DAY)).toBe(true);
    const weekly = { frequency: 'weekly' as const, keep: 5 };
    expect(isBackupDue(weekly, T0, T0 + 3 * DAY)).toBe(false);
    expect(isBackupDue(weekly, T0, T0 + 7 * DAY)).toBe(true);
    expect(nextBackupAt(weekly, T0, T0 + DAY)).toBe(T0 + 7 * DAY - 2 * HOUR);
  });

  it('treats a snapshot dated in the future (clock moved back) as due', () => {
    expect(isBackupDue({ frequency: 'daily', keep: 5 }, T0 + 30 * DAY, T0)).toBe(true);
  });

  it('parses stored schedules defensively', () => {
    expect(parseSchedule(null)).toEqual(DEFAULT_SCHEDULE);
    expect(parseSchedule({ frequency: 'hourly', keep: 3 })).toEqual({ frequency: 'off', keep: 3 });
    expect(parseSchedule({ frequency: 'daily', keep: 999 })).toEqual({ frequency: 'daily', keep: 30 });
    expect(parseSchedule({ frequency: 'weekly', keep: 0 })).toEqual({ frequency: 'weekly', keep: 1 });
    expect(parseSchedule({ frequency: 'weekly', keep: 'x' })).toEqual({ frequency: 'weekly', keep: 5 });
  });
});

describe('full backups include pictures on notebook pages', () => {
  it('backs up notebook-images files and restores them on another device', async () => {
    const a = await seeded('a');
    const dest = `${a.fs.cacheRoot}out/A.emerald`;
    const { manifest } = await createBackup({ ...a.env, now: () => T0 }, dest);
    expect(manifest.files.map((f) => f.path)).toContain('notebook-images/photo1.jpg');

    const b = await device('b');
    nfs.mkdirSync(toPath(`${b.fs.cacheRoot}in/`), { recursive: true });
    nfs.writeFileSync(toPath(`${b.fs.cacheRoot}in/A.emerald`), nfs.readFileSync(toPath(dest)));
    await restoreBackup(b.env, `${b.fs.cacheRoot}in/A.emerald`);
    expect(b.readBytes('notebook-images/photo1.jpg')).toEqual(PHOTO);
    const rows = await b.host.db().getAllAsync<{ file_path: string }>('SELECT file_path FROM page_images');
    expect(rows).toEqual([{ file_path: 'notebook-images/photo1.jpg' }]);
  });
});

describe('incremental automatic backups', () => {
  it('stores each file once and only copies what changed', async () => {
    const a = await seeded('a');
    const first = await createAutoSnapshot({ ...a.env, now: () => T0 }, 5);
    expect(first.reusedFiles).toBe(0);
    expect(first.manifest.files.map((f) => f.path).sort()).toEqual([
      'documents/d1.pdf',
      'flashcard-images/img1.jpg',
      'notebook-images/photo1.jpg',
    ]);
    const blobsAfterFirst = blobCount(a);
    expect(blobsAfterFirst).toBe(4); // three files and the database

    // Next day: one new picture, nothing else changed.
    a.writeFile('notebook-images/photo2.jpg', new Uint8Array(500).fill(7));
    await a.host
      .db()
      .runAsync("UPDATE page_images SET file_path = 'notebook-images/photo2.jpg' WHERE id = 'img1'");
    const second = await createAutoSnapshot({ ...a.env, now: () => T0 + DAY }, 5);
    expect(second.reusedFiles).toBe(2);
    // The new picture and a new database; the PDF and flashcard image are shared.
    expect(second.addedBytes).toBe(500 + second.manifest.database.size);
    expect(blobCount(a)).toBe(blobsAfterFirst + 2);

    const list = await listAutoSnapshots(a.fs);
    expect(list.map((s) => s.createdAt)).toEqual([T0 + DAY, T0]);
    expect(autoBackupBytes(a.fs)).toBeGreaterThan(PDF.length);
  });

  it('prunes old snapshots and the files only they used', async () => {
    const a = await seeded('a');
    await createAutoSnapshot({ ...a.env, now: () => T0 }, 2);
    a.writeFile('notebook-images/photo2.jpg', new Uint8Array(500).fill(7));
    await a.host
      .db()
      .runAsync("UPDATE page_images SET file_path = 'notebook-images/photo2.jpg' WHERE id = 'img1'");
    await createAutoSnapshot({ ...a.env, now: () => T0 + DAY }, 2);
    const third = await createAutoSnapshot({ ...a.env, now: () => T0 + 2 * DAY }, 2);
    expect(third.pruned).toBe(1);
    const list = await listAutoSnapshots(a.fs);
    expect(list.map((s) => s.createdAt)).toEqual([T0 + 2 * DAY, T0 + DAY]);
    // photo1 was only in the first snapshot, so its blob is gone.
    const referenced = new Set(list.flatMap((s) => [s.manifest.database.sha256, ...s.manifest.files.map((f) => f.sha256)]));
    expect(blobCount(a)).toBe(referenced.size);
    expect(await pruneAutoSnapshots(a.fs, 1)).toBe(1);
    expect((await listAutoSnapshots(a.fs)).map((s) => s.createdAt)).toEqual([T0 + 2 * DAY]);
  });

  it('materializes a snapshot as a normal backup and restores it', async () => {
    const a = await seeded('a');
    const snap = await createAutoSnapshot({ ...a.env, now: () => T0 }, 5);
    // Later mistakes: a notebook is deleted and a file is lost.
    await a.host.db().runAsync('DELETE FROM notebooks');
    nfs.rmSync(toPath(`${a.fs.documentRoot}notebook-images/photo1.jpg`));

    const archive = await materializeSnapshot(a.fs, snap.id, `${a.fs.cacheRoot}m/snap.emerald`);
    expect(archive.manifest.files).toHaveLength(3);

    await restoreAutoSnapshot({ ...a.env, now: () => T0 + HOUR }, snap.id);
    const titles = await a.host.db().getAllAsync<{ title: string }>('SELECT title FROM notebooks');
    expect(titles).toEqual([{ title: 'Cell biology' }]);
    expect(a.readBytes('notebook-images/photo1.jpg')).toEqual(PHOTO);
    // Snapshots live under backups/, which a restore never replaces.
    expect((await listAutoSnapshots(a.fs)).map((s) => s.id)).toEqual([snap.id]);
  });

  it('refuses an incomplete snapshot instead of producing a broken backup', async () => {
    const a = await seeded('a');
    const snap = await createAutoSnapshot({ ...a.env, now: () => T0 }, 5);
    const pdf = snap.manifest.files.find((f) => f.path === 'documents/d1.pdf')!;
    nfs.rmSync(toPath(`${a.fs.documentRoot}backups/auto/blobs/${pdf.sha256}`));
    await expect(materializeSnapshot(a.fs, snap.id, `${a.fs.cacheRoot}m/x.emerald`)).rejects.toThrow(/incomplete/);
    await expect(materializeSnapshot(a.fs, '../evil.json', `${a.fs.cacheRoot}m/x.emerald`)).rejects.toThrow(/does not exist/);
  });
});

describe('data export with notes', () => {
  it('adds notebooks as Markdown with their pictures, and the graph', async () => {
    const a = await seeded('a');
    const dest = `${a.fs.cacheRoot}export.zip`;
    const result = await writeDataExport(a.fs, a.host.db(), dest, undefined, T0);
    const zip = unzipSync(new Uint8Array(nfs.readFileSync(toPath(dest))));
    const names = Object.keys(zip);
    expect(names.length).toBe(result.files);
    const md = strFromU8(zip['Emerald export 2026-11-02/notes/cell-biology.md']!);
    expect(md).toContain('![Picture](assets/photo1.jpg)');
    expect(zip['Emerald export 2026-11-02/notes/assets/photo1.jpg']).toEqual(PHOTO);
  });
});

describe('restore preview', () => {
  it('compares counts with the device and shows titles from the backup', async () => {
    const a = await seeded('a');
    const dest = `${a.fs.cacheRoot}out/A.emerald`;
    await createBackup({ ...a.env, now: () => T0 }, dest);
    // After the backup: one more notebook on the device.
    await notebookWithImage(a.host.db(), 'Genetics', 'img2');

    const preview = await previewBackup(a.env, dest, a.host.db());
    const notebooks = preview.rows.find((r) => r.table === 'notebooks')!;
    expect(notebooks).toMatchObject({ backup: 1, current: 2 });
    expect(preview.rows.find((r) => r.table === 'page_images')).toMatchObject({ backup: 1, current: 2 });
    expect(preview.samples.find((s) => s.label === 'Recent notebooks')?.titles).toEqual(['Cell biology']);
    expect(preview.samples.find((s) => s.label === 'Courses')?.titles).toEqual(['Linear Algebra A']);
    expect(preview.fileBytes).toBe(PDF.length + JPG.length + PHOTO.length);
    // The scratch copy of the backup's database is cleaned up.
    expect(nfs.readdirSync(toPath(a.fs.cacheRoot)).filter((n) => n.startsWith('emerald-preview'))).toEqual([]);
  });
});
