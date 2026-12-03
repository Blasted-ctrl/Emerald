/**
 * @jest-environment node
 */
import { LATEST_SCHEMA_VERSION } from '@/database/migrations';
import {
  assertChecksum,
  BACKUP_FORMAT,
  BackupValidationError,
  buildManifest,
  DATABASE_ENTRY,
  describeCounts,
  formatBytes,
  validateManifest,
} from '@/services/backup/manifest';

const SHA = 'a'.repeat(64);

function manifest(overrides: Record<string, unknown> = {}) {
  const base = buildManifest({
    appVersion: '0.3.0',
    schemaVersion: LATEST_SCHEMA_VERSION,
    createdAt: Date.UTC(2026, 11, 1),
    platform: 'android 35',
    documentRoot: 'file:///data/user/0/app.emerald/files/',
    database: { size: 4096, sha256: SHA },
    counts: { courses: 2, flashcards: 1 },
    files: [
      { path: 'flashcard-images/b.jpg', size: 3, sha256: 'b'.repeat(64) },
      { path: 'documents/a.pdf', size: 10, sha256: SHA },
    ],
  });
  return { ...JSON.parse(JSON.stringify(base)), ...overrides } as Record<string, unknown>;
}

function expectInvalid(raw: unknown, message: RegExp, latest?: number) {
  expect(() => validateManifest(raw, latest)).toThrow(BackupValidationError);
  expect(() => validateManifest(raw, latest)).toThrow(message);
}

describe('buildManifest', () => {
  it('records the format, schema, date and sorted file list', () => {
    const m = validateManifest(manifest());
    expect(m.app).toBe('emerald');
    expect(m.format).toBe(BACKUP_FORMAT);
    expect(m.schemaVersion).toBe(LATEST_SCHEMA_VERSION);
    expect(m.createdAt).toBe('2026-12-01T00:00:00.000Z');
    expect(m.database.entry).toBe(DATABASE_ENTRY);
    expect(m.files.map((f) => f.path)).toEqual(['documents/a.pdf', 'flashcard-images/b.jpg']);
    expect(m.missingFiles).toEqual([]);
  });
});

describe('validateManifest', () => {
  it('rejects anything that is not an Emerald backup', () => {
    expectInvalid(null, /not an Emerald backup/);
    expectInvalid([], /not an Emerald backup/);
    expectInvalid(manifest({ app: 'goodnotes' }), /not an Emerald backup/);
  });

  it('rejects a newer archive format', () => {
    expectInvalid(manifest({ format: BACKUP_FORMAT + 1 }), /newer version of Emerald/);
  });

  it('rejects a newer database schema but accepts older ones', () => {
    expectInvalid(manifest({ schemaVersion: LATEST_SCHEMA_VERSION + 1 }), /newer database/);
    expect(validateManifest(manifest({ schemaVersion: 1 })).schemaVersion).toBe(1);
    expectInvalid(manifest({ schemaVersion: 3 }), /newer database \(v3\)/, 2);
  });

  it('rejects missing or malformed checksums and sizes', () => {
    expectInvalid(manifest({ database: { entry: DATABASE_ENTRY, size: 4096, sha256: 'xyz' } }), /database entry/);
    expectInvalid(manifest({ database: { entry: DATABASE_ENTRY, size: 0, sha256: SHA } }), /database entry/);
    expectInvalid(manifest({ files: [{ path: 'documents/a.pdf', size: 1, sha256: 'B'.repeat(64) }] }), /file list/);
    expectInvalid(manifest({ files: [{ path: 'documents/a.pdf', size: -1, sha256: SHA }] }), /file list/);
    expectInvalid(manifest({ counts: { courses: 'two' } }), /contents list/);
    expectInvalid(manifest({ createdAt: 'yesterday' }), /date/);
  });

  it('rejects file paths that could escape the app folder or overwrite the database', () => {
    for (const path of ['../evil.pdf', 'documents/../../x', '/etc/passwd', 'documents\\a.pdf', 'SQLite/emerald.db', 'backups/x.emerald', 'loose.pdf', 'documents//a.pdf', 'C:/x/y.pdf']) {
      expectInvalid(manifest({ files: [{ path, size: 1, sha256: SHA }] }), /file list/);
    }
  });

  it('rejects duplicate files', () => {
    const f = { path: 'documents/a.pdf', size: 1, sha256: SHA };
    expectInvalid(manifest({ files: [f, f] }), /listed twice/);
  });
});

describe('assertChecksum', () => {
  it('passes matching digests in any case and fails mismatches with a readable message', () => {
    expect(() => assertChecksum('documents/a.pdf', SHA, SHA.toUpperCase())).not.toThrow();
    expect(() => assertChecksum('documents/a.pdf', SHA, 'c'.repeat(64))).toThrow(/documents\/a\.pdf does not match its checksum/);
  });
});

describe('summaries', () => {
  it('describes counts in plain words, skipping empty tables', () => {
    expect(describeCounts({ courses: 1, notebooks: 0, flashcards: 1200, documents: 2 })).toEqual([
      '1 course',
      '2 PDFs',
      `${(1200).toLocaleString()} flashcards`,
    ]);
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(300 * 1024 * 1024)).toBe('300 MB');
  });
});
