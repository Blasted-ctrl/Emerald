/**
 * @jest-environment node
 */
import {
  findRootReferences,
  isSafeRelativePath,
  looksLikeRelativeFilePath,
  remapRoot,
  resolveRelative,
  rootPairs,
  toRelativePath,
} from '@/services/backup/paths';

const OLD = 'file:///data/user/0/app.emerald/files/';
const NEW = 'file:///data/user/10/app.emerald/files/';

describe('isSafeRelativePath', () => {
  it('accepts ordinary nested paths', () => {
    expect(isSafeRelativePath('documents/01HX.pdf')).toBe(true);
    expect(isSafeRelativePath('flashcard-images/Lecture photo 1.jpg')).toBe(true);
  });
  it('rejects traversal, absolute, reserved and odd paths', () => {
    for (const p of ['', 'a.pdf', '../a/b', 'a/../b', 'a/./b', '/a/b', 'a\\b', 'a/b:c', 'SQLite/x.db', '.emerald-restore/x/y', ' a/b', 'a/b\n']) {
      expect(isSafeRelativePath(p)).toBe(false);
    }
    expect(isSafeRelativePath(42)).toBe(false);
  });
});

describe('toRelativePath / resolveRelative', () => {
  it('turns URIs and plain paths under the root into relative paths', () => {
    expect(toRelativePath(`${OLD}flashcard-images/x.jpg`, OLD)).toBe('flashcard-images/x.jpg');
    expect(toRelativePath('/data/user/0/app.emerald/files/documents/a.pdf', OLD)).toBe('documents/a.pdf');
    expect(toRelativePath(`${OLD}documents/My%20notes.pdf`, OLD)).toBe('documents/My notes.pdf');
  });
  it('ignores anything outside the root', () => {
    expect(toRelativePath('file:///data/user/0/app.emerald/cache/x.jpg', OLD)).toBeNull();
    expect(toRelativePath(`${OLD}../secret/x`, OLD)).toBeNull();
    expect(toRelativePath(`${OLD}SQLite/emerald.db`, OLD)).toBeNull();
  });
  it('round-trips through resolveRelative with encoding', () => {
    const uri = resolveRelative(NEW, 'documents/My notes #1.pdf');
    expect(uri).toBe(`${NEW}documents/My%20notes%20%231.pdf`);
    expect(toRelativePath(uri, NEW)).toBe('documents/My notes #1.pdf');
  });
});

describe('findRootReferences', () => {
  it('finds URIs inside JSON and prose', () => {
    const json = JSON.stringify({ images: [`${OLD}flashcard-images/a.jpg`, `${OLD}flashcard-images/b.png`], other: 'https://example.com/x.jpg' });
    expect(findRootReferences(json, OLD)).toEqual(['flashcard-images/a.jpg', 'flashcard-images/b.png']);
    expect(findRootReferences(`See (${OLD}documents/a.pdf).`, OLD)).toEqual(['documents/a.pdf']);
  });
  it('finds a plain path once, not again inside its URI', () => {
    expect(findRootReferences(`${OLD}documents/a.pdf and /data/user/0/app.emerald/files/documents/b.pdf`, OLD)).toEqual([
      'documents/a.pdf',
      'documents/b.pdf',
    ]);
  });
});

describe('looksLikeRelativeFilePath', () => {
  it('matches stored relative paths but not prose or URLs', () => {
    expect(looksLikeRelativeFilePath('documents/01HX.pdf')).toBe(true);
    expect(looksLikeRelativeFilePath('and/or something')).toBe(false);
    expect(looksLikeRelativeFilePath('https://x.com/a.pdf')).toBe(false);
    expect(looksLikeRelativeFilePath('1/2')).toBe(false);
  });
});

describe('remapRoot', () => {
  it('rewrites URIs and plain paths from the old install to the new one', () => {
    const value = JSON.stringify({ a: `${OLD}flashcard-images/a.jpg`, b: '/data/user/0/app.emerald/files/documents/b.pdf' });
    const out = remapRoot(value, OLD, NEW);
    expect(out).toContain(`${NEW}flashcard-images/a.jpg`);
    expect(out).toContain('/data/user/10/app.emerald/files/documents/b.pdf');
    expect(out).not.toContain('/user/0/');
  });
  it('is a no-op on the same device', () => {
    expect(rootPairs(OLD, OLD.slice(0, -1))).toEqual([]);
    expect(remapRoot(`${OLD}x/y.jpg`, OLD, OLD)).toBe(`${OLD}x/y.jpg`);
  });
  it('does not rewrite twice when the new root contains the old plain path', () => {
    const oldRoot = 'file:///files/';
    const newRoot = 'file:///x/files/';
    expect(remapRoot(`${oldRoot}documents/a.pdf`, oldRoot, newRoot)).toBe(`${newRoot}documents/a.pdf`);
  });
});
