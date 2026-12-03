import { documentsRepo } from '@/database/repositories/documents';
import { inkRepo } from '@/database/repositories/ink';
import { notebooksRepo } from '@/database/repositories/notebooks';
import type { TextElement } from '@/features/ink/types';

import type { NodeSqlDatabase } from '../helpers/nodeDb';

/** A PDF whose pages already have extracted text. */
export async function addDocument(db: NodeSqlDatabase, title: string, pages: string[], opts: { folderId?: string | null; courseId?: string | null } = {}) {
  const id = await documentsRepo.create(db, {
    title,
    fileName: `${title}.pdf`,
    filePath: `documents/${title}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 100,
    pageSizes: pages.map(() => ({ width: 600, height: 800 })),
    courseId: opts.courseId ?? null,
    folderId: opts.folderId ?? null,
  });
  for (const [i, text] of pages.entries()) await documentsRepo.savePageText(db, id, i, text);
  await documentsRepo.setTextStatus(db, id, 'indexed');
  return id;
}

/** A notebook with typed text boxes on its first page. */
export async function addNotebook(db: NodeSqlDatabase, title: string, texts: string[], opts: { folderId?: string | null } = {}) {
  const id = await notebooksRepo.create(db, { title, courseId: null, paperTemplate: 'lined', folderId: opts.folderId ?? null });
  const [page] = await notebooksRepo.listPages(db, id);
  for (const [i, text] of texts.entries()) {
    const el: TextElement = { id: `${id}-t${i}`, kind: 'text', x: 40, y: 40 + i * 60, width: 400, text, fontSize: 22, color: '#000', z: i };
    await inkRepo.upsertText(db, { kind: 'notebook', pageId: page!.id }, el);
  }
  return { id, pageId: page!.id };
}

export async function addFolder(db: NodeSqlDatabase, id: string, parentId: string | null = null) {
  await db.runAsync('INSERT INTO folders (id, parent_id, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)', [id, parentId, id]);
  return id;
}
