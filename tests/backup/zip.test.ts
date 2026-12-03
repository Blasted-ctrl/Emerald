/**
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import * as nfs from 'node:fs';
import * as npath from 'node:path';

import { strFromU8, strToU8, unzipSync } from 'fflate';

import { getSchemaVersion, LATEST_SCHEMA_VERSION } from '@/database/migrations';
import { crc32 } from '@/services/backup/crc32';
import { findFileReferences, tableCounts } from '@/services/backup/dbScan';
import { assertChecksum, buildManifest, DATABASE_ENTRY, fileEntryName, MANIFEST_ENTRY, validateManifest } from '@/services/backup/manifest';
import {
  extractZipEntry,
  memorySink,
  memorySource,
  readZipDirectory,
  readZipEntry,
  writeZip,
  ZipFormatError,
  type ZipInput,
} from '@/services/backup/zip';

import { createTestDb } from '../helpers/nodeDb';
import { NodeFileDatabase, tempDir, toUri } from './nodePlatform';
import { seed } from './seed';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

function pseudoRandom(n: number, seedValue = 7): Uint8Array {
  const out = new Uint8Array(n);
  let x = seedValue;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out[i] = x >>> 16;
  }
  return out;
}

function streamed(name: string, bytes: Uint8Array, compress = false): ZipInput {
  return { name, size: bytes.length, open: () => memorySource(bytes), compress };
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(strToU8('123456789'))).toBe(0xcbf43926);
  });
});

describe('writeZip / readZip', () => {
  it('round-trips stored, deflated, empty and multi-chunk entries', async () => {
    const pdf = pseudoRandom(300_000);
    // Data that contains ZIP signatures must not confuse the reader.
    pdf.set([0x50, 0x4b, 0x07, 0x08, 0x50, 0x4b, 0x01, 0x02], 1000);
    const text = strToU8('hello '.repeat(10_000));
    const sink = memorySink();
    let progress = 0;
    await writeZip(
      sink,
      [
        { name: 'manifest.json', bytes: strToU8('{"a":1}'), compress: true },
        streamed('files/documents/a.pdf', pdf),
        streamed('files/notes/b.txt', text, true),
        streamed('files/x/empty.bin', new Uint8Array(0)),
        { name: 'files/ünïcode/ß.txt', bytes: strToU8('ok') },
      ],
      { chunkSize: 64 * 1024, onProgress: (d) => (progress = d) },
    );
    expect(progress).toBe(7 + pdf.length + text.length + 2);
    const zip = sink.bytes();

    const src = memorySource(zip);
    const entries = await readZipDirectory(src);
    expect([...entries.keys()].sort()).toEqual(
      ['files/documents/a.pdf', 'files/notes/b.txt', 'files/x/empty.bin', 'files/ünïcode/ß.txt', 'manifest.json'].sort(),
    );
    expect(entries.get('files/documents/a.pdf')!.method).toBe(0);
    expect(entries.get('files/notes/b.txt')!.method).toBe(8);
    expect(entries.get('files/notes/b.txt')!.compressedSize).toBeLessThan(text.length / 10);

    const out = memorySink();
    await extractZipEntry(src, entries.get('files/documents/a.pdf')!, out, { chunkSize: 10_000 });
    expect(sha(out.bytes())).toBe(sha(pdf));
    expect(strFromU8(await readZipEntry(src, entries.get('files/notes/b.txt')!))).toBe('hello '.repeat(10_000));
    expect((await readZipEntry(src, entries.get('files/x/empty.bin')!)).length).toBe(0);
    expect(strFromU8(await readZipEntry(src, entries.get('files/ünïcode/ß.txt')!))).toBe('ok');

    // Standard tools can read it too.
    const std = unzipSync(zip);
    expect(sha(std['files/documents/a.pdf']!)).toBe(sha(pdf));
  });

  it('detects corrupted data with the CRC', async () => {
    const pdf = pseudoRandom(5000);
    const sink = memorySink();
    await writeZip(sink, [streamed('files/documents/a.pdf', pdf)]);
    const zip = sink.bytes();
    const entry = (await readZipDirectory(memorySource(zip))).get('files/documents/a.pdf')!;
    zip[entry.localHeaderOffset + 30 + 'files/documents/a.pdf'.length + 100] ^= 0xff;
    await expect(readZipEntry(memorySource(zip), entry)).rejects.toThrow(/checksum mismatch/);
  });

  it('rejects files that are not ZIP archives or are truncated', async () => {
    await expect(readZipDirectory(memorySource(strToU8('%PDF-1.7 not a zip at all, just text....')))).rejects.toBeInstanceOf(ZipFormatError);
    const sink = memorySink();
    await writeZip(sink, [{ name: 'a.txt', bytes: strToU8('x'.repeat(1000)) }]);
    const zip = sink.bytes();
    await expect(readZipDirectory(memorySource(zip.subarray(0, zip.length - 30)))).rejects.toBeInstanceOf(ZipFormatError);
  });

  it('refuses a source whose size changed since it was listed', async () => {
    const bytes = pseudoRandom(100);
    await expect(writeZip(memorySink(), [{ name: 'a', size: 99, open: () => memorySource(bytes) }])).rejects.toThrow(/changed/);
  });
});

describe('database + files round trip through a ZIP (node:sqlite)', () => {
  it('backs up real database bytes and fake files, then reads and validates them back', async () => {
    const root = 'file:///data/user/0/app.emerald/files/';
    const db = await createTestDb();
    await seed(db, root);

    // A consistent single-file copy of the database, as the app's snapshot step produces.
    const dir = tempDir('zip');
    const snapPath = npath.join(dir, 'snapshot.db');
    db.raw.exec(`VACUUM INTO '${snapPath.replace(/'/g, "''")}'`);
    const dbBytes = new Uint8Array(nfs.readFileSync(snapPath));

    const refs = await findFileReferences(db, root);
    expect([...refs.paths].sort()).toEqual(['documents/d1.pdf', 'flashcard-images/img1.jpg']);
    const fakeFiles: Record<string, Uint8Array> = {
      'documents/d1.pdf': strToU8('%PDF-1.7 fake'),
      'flashcard-images/img1.jpg': pseudoRandom(2048),
    };
    const manifest = buildManifest({
      appVersion: 'test',
      schemaVersion: await getSchemaVersion(db),
      createdAt: Date.now(),
      platform: 'node',
      documentRoot: root,
      database: { size: dbBytes.length, sha256: sha(dbBytes) },
      counts: await tableCounts(db),
      files: Object.entries(fakeFiles).map(([path, b]) => ({ path, size: b.length, sha256: sha(b) })),
    });
    const sink = memorySink();
    await writeZip(sink, [
      { name: MANIFEST_ENTRY, bytes: strToU8(JSON.stringify(manifest)), compress: true },
      streamed(DATABASE_ENTRY, dbBytes, true),
      ...Object.entries(fakeFiles).map(([p, b]) => streamed(fileEntryName(p), b)),
    ]);

    // Read it back as restore does.
    const src = memorySource(sink.bytes());
    const entries = await readZipDirectory(src);
    const back = validateManifest(JSON.parse(strFromU8(await readZipEntry(src, entries.get(MANIFEST_ENTRY)!))));
    expect(back.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(back.counts.courses).toBe(1);
    expect(back.counts.flashcards).toBe(1);
    const restoredDb = await readZipEntry(src, entries.get(DATABASE_ENTRY)!, 64 * 1024 * 1024);
    assertChecksum('the database', back.database.sha256, sha(restoredDb));
    for (const f of back.files) assertChecksum(f.path, f.sha256, sha(await readZipEntry(src, entries.get(fileEntryName(f.path))!)));

    const restoredPath = npath.join(dir, 'restored.db');
    nfs.writeFileSync(restoredPath, restoredDb);
    const restored = new NodeFileDatabase(restoredPath);
    const course = await restored.getFirstAsync<{ name: string }>('SELECT name FROM courses');
    expect(course?.name).toBe('Linear Algebra A');
    expect(await getSchemaVersion(restored)).toBe(LATEST_SCHEMA_VERSION);
    await restored.close();
    nfs.rmSync(dir, { recursive: true, force: true });
    expect(toUri(dir)).toMatch(/^file:\/\//);
  });
});
