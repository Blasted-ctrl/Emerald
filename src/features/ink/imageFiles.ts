import { Directory, File, Paths } from 'expo-file-system';

/**
 * Pictures on notebook pages are copied into the app's document directory
 * (so deleting the original from the gallery cannot break a page) and
 * referred to by a path relative to it, which backups follow. This module
 * only deals with the files, so exports can use it without loading Skia;
 * decoding lives in images.ts and import in imageImport.ts.
 */
export const IMAGE_FOLDER = 'notebook-images';

export function imageUri(file: string): string {
  const root = Paths.document.uri.replace(/\/+$/, '');
  return `${root}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

export function imageFolder(): Directory {
  const dir = new Directory(Paths.document, IMAGE_FOLDER);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * Deletes stored page images that no page refers to any more. Run when no
 * editor holds undo history (at startup). Only touches Emerald's image folder.
 */
export async function removeUnusedImages(unused: (files: string[]) => Promise<string[]>): Promise<number> {
  const dir = new Directory(Paths.document, IMAGE_FOLDER);
  if (!dir.exists) return 0;
  const files = dir
    .list()
    .filter((e): e is File => e instanceof File)
    .map((f) => `${IMAGE_FOLDER}/${f.name}`);
  let removed = 0;
  for (const file of await unused(files)) {
    try {
      new File(Paths.document, ...file.split('/')).delete();
      removed++;
    } catch (e) {
      console.warn('[images] could not delete', file, e);
    }
  }
  return removed;
}
