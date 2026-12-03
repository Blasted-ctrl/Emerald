/**
 * Path rules for files inside the app's document directory.
 *
 * Backups store every file path relative to the document directory, because
 * the absolute location changes between installs and devices
 * (`file:///data/user/0/<package>/files/` on Android). Paths are checked
 * before anything is written, so a crafted archive cannot escape the app's
 * folder ("zip slip").
 */

/** Top-level folders under the document directory that hold app files (as opposed to the database or backups). */
export const KNOWN_FILE_FOLDERS = ['documents', 'flashcard-images', 'notebook-images'] as const;

/** Top-level names that backup and restore must never treat as user files. */
export const RESERVED_TOP_LEVEL = ['SQLite', 'backups', '.emerald-restore', '.emerald-work'] as const;

const MAX_PATH_LENGTH = 512;

/** Ensures a folder URI ends with exactly one "/". */
export function folderUri(uri: string): string {
  return uri.replace(/\/+$/, '') + '/';
}

/** A forward-slash relative path that stays inside the root and is a normal file name on Android and iOS. */
export function isSafeRelativePath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > MAX_PATH_LENGTH) return false;
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  if (/[\u0000-\u001f\u007f:*?"<>|]/.test(path)) return false;
  const segments = path.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..' || s.trim() !== s)) return false;
  if ((RESERVED_TOP_LEVEL as readonly string[]).includes(segments[0]!)) return false;
  return segments.length >= 2;
}

export function topLevelFolder(relativePath: string): string {
  return relativePath.split('/')[0]!;
}

/** Absolute URI of a relative path under `root`, percent-encoding each segment. */
export function resolveRelative(root: string, relativePath: string): string {
  return folderUri(root) + relativePath.split('/').map(encodeURIComponent).join('/');
}

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** The plain filesystem path form of a `file://` folder URI, or null when it is not one. */
export function plainPathOf(root: string): string | null {
  if (!root.startsWith('file://')) return null;
  const decoded = safeDecode(root.slice('file://'.length));
  return decoded && decoded.startsWith('/') ? folderUri(decoded) : null;
}

/** The forms a reference to `root` can take in stored data: the URI, then the plain path. */
export function rootForms(root: string): string[] {
  const forms = [folderUri(root)];
  const plain = plainPathOf(root);
  if (plain) forms.push(plain);
  return forms;
}

/**
 * Converts an absolute URI (or plain path) below `root` into a decoded
 * relative path. Returns null for anything outside `root` or unsafe.
 */
export function toRelativePath(value: string, root: string): string | null {
  for (const r of rootForms(root)) {
    if (!value.startsWith(r)) continue;
    const rest = value.slice(r.length).split(/[?#]/)[0]!;
    const segments = rest.split('/').map(safeDecode);
    if (segments.some((s) => s == null)) return null;
    const rel = segments.join('/');
    return isSafeRelativePath(rel) ? rel : null;
  }
  return null;
}

/** Characters that end a URI embedded in JSON, Markdown or prose. */
const URI_TAIL = /^[^\s"'<>()[\]{}|\\^`,]+/;

/** Every reference to a file below `root` found anywhere inside `text` (URIs and plain paths). */
export function findRootReferences(text: string, root: string): string[] {
  const out: string[] = [];
  const plain = plainPathOf(root);
  for (const r of rootForms(root)) {
    let from = 0;
    for (;;) {
      const at = text.indexOf(r, from);
      if (at < 0) break;
      // A plain path inside a file:// URI was already handled by the URI form.
      const insideUri = r === plain && text.slice(Math.max(0, at - 7), at) === 'file://';
      const tail = URI_TAIL.exec(text.slice(at + r.length))?.[0] ?? '';
      from = at + r.length + tail.length;
      if (insideUri || !tail) continue;
      const rel = toRelativePath(r + tail.replace(/[.;:!]+$/, ''), root);
      if (rel) out.push(rel);
    }
  }
  return out;
}

/** A whole column value that looks like a relative file path ("documents/abc.pdf"). */
export function looksLikeRelativeFilePath(value: string): boolean {
  return /^[A-Za-z0-9_-]+(\/[^/\s]+)+$/.test(value) && /\.[A-Za-z0-9]{1,8}$/.test(value) && isSafeRelativePath(value);
}

/**
 * Rewrites references to `oldRoot` so they point at `newRoot` (both the
 * `file://` form and the plain path form).
 */
export function remapRoot(value: string, oldRoot: string, newRoot: string): string {
  const pairs = rootPairs(oldRoot, newRoot);
  let out = value;
  for (const [from, to] of pairs) out = out.split(from).join(to);
  return out;
}

/** The (from, to) replacements `remapRoot` applies, in order. Empty when nothing needs to change. */
export function rootPairs(oldRoot: string, newRoot: string): [string, string][] {
  const a = folderUri(oldRoot);
  const b = folderUri(newRoot);
  if (a === b) return [];
  const pairs: [string, string][] = [[a, b]];
  const plainA = plainPathOf(a);
  const plainB = plainPathOf(b);
  // Only rewrite plain paths when doing so cannot touch the URIs just written.
  if (plainA && plainB && plainA !== plainB && !b.includes(plainA)) pairs.push([plainA, plainB]);
  return pairs;
}
