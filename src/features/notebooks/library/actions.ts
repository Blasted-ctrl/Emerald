import { db } from '@/database/client';
import { foldersRepo, type Folder, type TrashedFolder } from '@/database/repositories/folders';
import { notesLibraryRepo, type ItemRef, type LibraryItem } from '@/database/repositories/notesLibrary';
import { tagsRepo } from '@/database/repositories/tags';
import { removeDocumentFiles } from '@/services/documents';
import { mutate, type Table } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import type { ID } from '@/types/models';

/** Folders, tags and trash state live beside notebooks and PDFs, so every library write refreshes both. */
export const LIBRARY_TABLES: Table[] = ['notebooks', 'documents'];

export const refOf = (i: Pick<LibraryItem, 'kind' | 'id'>): ItemRef => ({ kind: i.kind, id: i.id });

export function countLabel(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function itemsLabel(items: readonly { kind: ItemRef['kind'] }[]): string {
  const notebooks = items.filter((i) => i.kind === 'notebook').length;
  const pdfs = items.length - notebooks;
  if (!pdfs) return countLabel(notebooks, 'notebook');
  if (!notebooks) return countLabel(pdfs, 'PDF');
  return countLabel(items.length, 'item');
}

async function run<T>(task: () => Promise<T>, fallback: string): Promise<T | undefined> {
  try {
    return await mutate(LIBRARY_TABLES, task);
  } catch (e) {
    showError(e, fallback);
    return undefined;
  }
}

export async function restoreItems(items: readonly ItemRef[]): Promise<void> {
  const n = await run(() => notesLibraryRepo.restore(db(), items), 'Could not restore');
  if (n) showToast({ message: `Restored ${itemsLabel(items)}` });
}

/** Moves items to the trash with an undo. Nothing is deleted. */
export async function trashItems(items: readonly ItemRef[]): Promise<boolean> {
  if (!items.length) return false;
  const n = await run(() => notesLibraryRepo.trash(db(), items), 'Could not move to the trash');
  if (!n) return false;
  showToast({
    message: `Moved ${itemsLabel(items)} to the trash`,
    actionLabel: 'Undo',
    onAction: () => void restoreItems(items),
  });
  return true;
}

/** Permanent delete from the trash, after an explicit confirmation. */
export async function purgeItems(items: readonly LibraryItem[]): Promise<boolean> {
  if (!items.length) return false;
  const ok = await confirm({
    title: items.length === 1 ? `Delete ${items[0]!.title} permanently?` : `Delete ${itemsLabel(items)} permanently?`,
    message: 'This cannot be undone. Pages, ink, annotations and bookmarks are deleted, and stored PDFs are removed from Emerald. Original files you imported from are not affected.',
    confirmLabel: 'Delete permanently',
    destructive: true,
  });
  if (!ok) return false;
  const removed = await run(() => notesLibraryRepo.purge(db(), items.map(refOf)), 'Could not delete');
  if (!removed) return false;
  removeDocumentFiles(removed);
  showToast({ message: `Deleted ${itemsLabel(items)}` });
  return true;
}

export async function emptyTrash(entries: number): Promise<void> {
  if (!entries) return;
  const ok = await confirm({
    title: 'Empty the trash?',
    message: `Everything in the trash (${countLabel(entries, 'entry', 'entries')}) is deleted permanently. This cannot be undone.`,
    confirmLabel: 'Empty trash',
    destructive: true,
  });
  if (!ok) return;
  const removed = await run(() => notesLibraryRepo.emptyTrash(db()), 'Could not empty the trash');
  if (!removed) return;
  removeDocumentFiles(removed);
  showToast({ message: 'Trash emptied' });
}

export async function setFavorite(items: readonly ItemRef[], favorite: boolean): Promise<void> {
  await run(() => notesLibraryRepo.setFavorite(db(), items, favorite), 'Could not update favourites');
}

export async function moveItems(items: readonly ItemRef[], folderId: ID | null, folderName: string | null): Promise<void> {
  const done = await run(async () => {
    await notesLibraryRepo.move(db(), items, folderId);
    return true;
  }, 'Could not move');
  if (done) showToast({ message: `Moved ${itemsLabel(items)} to ${folderName ?? 'no folder'}` });
}

export async function duplicateNotebooks(ids: readonly ID[]): Promise<ID[]> {
  const created: ID[] = [];
  await run(async () => {
    for (const id of ids) created.push(await notesLibraryRepo.duplicateNotebook(db(), id));
  }, 'Could not duplicate');
  if (created.length) showToast({ message: `Duplicated ${countLabel(created.length, 'notebook')}` });
  return created;
}

export async function renameItem(item: ItemRef, title: string): Promise<void> {
  await mutate(LIBRARY_TABLES, () => notesLibraryRepo.rename(db(), item, title));
}

// Folders

export async function createFolder(name: string, parentId: ID | null, color: string | null): Promise<ID> {
  return mutate(LIBRARY_TABLES, () => foldersRepo.create(db(), { name, parentId, color }));
}

export async function updateFolder(folder: Folder, name: string, color: string | null): Promise<void> {
  await mutate(LIBRARY_TABLES, async () => {
    if (name.trim() !== folder.name) await foldersRepo.rename(db(), folder.id, name);
    if (color !== folder.color) await foldersRepo.setColor(db(), folder.id, color);
  });
}

export async function moveFolder(folder: Folder, parentId: ID | null, parentName: string | null): Promise<void> {
  const done = await run(async () => {
    await foldersRepo.move(db(), folder.id, parentId);
    return true;
  }, 'Could not move the folder');
  if (done) showToast({ message: `Moved ${folder.name} to ${parentName ?? 'the top level'}` });
}

export async function restoreFolder(folder: Pick<TrashedFolder, 'id' | 'name'>): Promise<void> {
  const done = await run(async () => {
    await foldersRepo.restore(db(), folder.id);
    return true;
  }, 'Could not restore the folder');
  if (done) showToast({ message: `Restored ${folder.name}` });
}

/** Moves a folder, its subfolders and their contents to the trash, after confirming. Returns true when moved. */
export async function trashFolder(folder: Folder): Promise<boolean> {
  const ok = await confirm({
    title: `Move ${folder.name} to the trash?`,
    message: folder.totalCount
      ? `The ${countLabel(folder.totalCount, 'item')} in it and its subfolders go to the trash with it. Nothing is deleted: you can restore the folder from the trash.`
      : 'Its subfolders go with it. You can restore it from the trash.',
    confirmLabel: 'Move to trash',
  });
  if (!ok) return false;
  const result = await run(() => foldersRepo.trash(db(), folder.id), 'Could not move the folder to the trash');
  if (!result) return false;
  showToast({
    message: `Moved ${folder.name} to the trash`,
    actionLabel: 'Undo',
    onAction: () => void restoreFolder(folder),
  });
  return true;
}

export async function purgeFolder(folder: TrashedFolder): Promise<void> {
  const ok = await confirm({
    title: `Delete ${folder.name} permanently?`,
    message: 'This cannot be undone. The folder, its subfolders and everything in them that is in the trash are deleted.',
    details: [`${countLabel(folder.folderCount, 'folder')}, ${countLabel(folder.itemCount, 'item')}`],
    confirmLabel: 'Delete permanently',
    destructive: true,
  });
  if (!ok) return;
  const removed = await run(() => notesLibraryRepo.purgeFolder(db(), folder.id), 'Could not delete the folder');
  if (!removed) return;
  removeDocumentFiles(removed);
  showToast({ message: `Deleted ${folder.name}` });
}

// Tags

export async function deleteTag(tag: { id: ID; name: string; itemCount: number }): Promise<boolean> {
  const ok = await confirm({
    title: `Delete the tag ${tag.name}?`,
    message: tag.itemCount
      ? `It is removed from ${countLabel(tag.itemCount, 'item')}. The notes themselves are not changed.`
      : 'No notes carry this tag.',
    confirmLabel: 'Delete tag',
    destructive: true,
  });
  if (!ok) return false;
  await run(() => tagsRepo.remove(db(), tag.id), 'Could not delete the tag');
  return true;
}
