import type { SqlDatabase } from '@/database/types';

import { tableCounts } from './dbScan';
import { inspectBackup } from './engine';
import { DATABASE_ENTRY, totalFileBytes, type BackupManifest } from './manifest';
import { folderUri } from './paths';
import type { BackupEnv } from './types';
import { extractZipEntry, readZipDirectory } from './zip';

/**
 * What restoring a backup would change, read before anything is replaced:
 * counts side by side with the data on the device now, and a few titles from
 * the backup so the user can recognise it ("is this the one from before I
 * deleted Chemistry?").
 */
export type PreviewRow = { table: string; label: string; backup: number; current: number };
export type PreviewSample = { label: string; titles: string[] };

export type BackupPreview = {
  manifest: BackupManifest;
  archiveBytes: number;
  fileBytes: number;
  rows: PreviewRow[];
  samples: PreviewSample[];
};

const ROWS: [table: string, label: string][] = [
  ['courses', 'Courses'],
  ['notebooks', 'Notebooks'],
  ['notebook_pages', 'Notebook pages'],
  ['page_images', 'Pictures on pages'],
  ['note_links', 'Note links'],
  ['documents', 'PDFs'],
  ['flashcards', 'Flashcards'],
  ['assignments', 'Assignments'],
  ['exams', 'Exam dates'],
  ['practice_exams', 'Practice exams'],
  ['ai_conversations', 'Tutor conversations'],
  ['study_guides', 'Study guides'],
  ['study_sessions', 'Study sessions'],
];

const SAMPLE_SIZE = 5;

/** Titles shown in the preview. Each query tolerates older schemas (a missing column or table just gives no titles). */
const SAMPLES: [label: string, sql: string][] = [
  ['Recent notebooks', 'SELECT title AS t FROM notebooks WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?'],
  ['Recent PDFs', 'SELECT title AS t FROM documents WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?'],
  ['Courses', 'SELECT name AS t FROM courses ORDER BY updated_at DESC LIMIT ?'],
];

async function sampleTitles(db: SqlDatabase): Promise<PreviewSample[]> {
  const out: PreviewSample[] = [];
  for (const [label, sql] of SAMPLES) {
    try {
      const rows = await db.getAllAsync<{ t: string | null }>(sql, [SAMPLE_SIZE]);
      const titles = rows.map((r) => (r.t ?? '').trim()).filter(Boolean);
      if (titles.length) out.push({ label, titles });
    } catch {
      // Older or newer schema: leave this list out.
    }
  }
  return out;
}

/** Compares a backup with the current data. Reads only; the backup's database is opened from a scratch copy. */
export async function previewBackup(
  env: Pick<BackupEnv, 'fs' | 'host'>,
  uri: string,
  current: SqlDatabase,
): Promise<BackupPreview> {
  const { fs, host } = env;
  const info = await inspectBackup({ fs }, uri);
  const nowCounts = await tableCounts(current);
  const work = `${folderUri(fs.cacheRoot)}emerald-preview-${Math.floor(Math.random() * 1e9)}/`;
  const dbUri = `${work}preview.db`;
  fs.remove(work);
  fs.makeDirectory(work);
  let samples: PreviewSample[] = [];
  try {
    const src = fs.openRead(uri);
    try {
      const entries = await readZipDirectory(src);
      const entry = entries.get(DATABASE_ENTRY)!;
      const sink = fs.openWrite(dbUri);
      try {
        await extractZipEntry(src, entry, sink);
      } finally {
        sink.close();
      }
    } finally {
      src.close();
    }
    const snap = await host.openFile(dbUri);
    try {
      samples = await sampleTitles(snap);
    } finally {
      await snap.close();
    }
  } catch {
    // Titles are a nicety; counts from the manifest are still shown.
    samples = [];
  } finally {
    fs.remove(work);
  }
  const rows = ROWS.map(([table, label]) => ({
    table,
    label,
    backup: info.manifest.counts[table] ?? 0,
    current: nowCounts[table] ?? 0,
  })).filter((r) => r.backup || r.current);
  return { manifest: info.manifest, archiveBytes: info.archiveBytes, fileBytes: totalFileBytes(info.manifest), rows, samples };
}
