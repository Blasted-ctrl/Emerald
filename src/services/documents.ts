import { Skia, type SkImage } from '@shopify/react-native-skia';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';

import { db } from '@/database/client';
import { documentsRepo, type DocumentSummary } from '@/database/repositories/documents';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import { EmeraldPdf } from '../../modules/emerald-pdf';

/** True where the native renderer is available (the Android/iOS app, not web or Expo Go). */
export const pdfSupported = EmeraldPdf != null;

const DOCS_DIR = 'documents';

function documentsDir(): Directory {
  const dir = new Directory(Paths.document, DOCS_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Absolute URI of a stored document. Paths in the database are relative to the app's document directory. */
export function documentUri(doc: Pick<DocumentSummary, 'filePath'>): string {
  return new File(Paths.document, doc.filePath).uri;
}

function pageCacheDir(documentId: ID): Directory {
  const dir = new Directory(Paths.cache, 'pdf-pages', documentId);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * Lets the user pick one or more PDFs, copies them into Emerald's storage
 * (the originals are never modified) and records them. Returns the new ids.
 */
export async function importPdfs(courseId: ID | null): Promise<ID[]> {
  if (!EmeraldPdf) throw new Error('PDF import needs the Emerald Android app');
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    multiple: true,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return [];
  const ids: ID[] = [];
  for (const asset of result.assets) {
    const id = createId();
    const fileName = asset.name || `${id}.pdf`;
    const dest = new File(documentsDir(), `${id}.pdf`);
    try {
      // copy() is asynchronous in SDK 58: wait for it before reading the file.
      await new File(asset.uri).copy(dest);
      if (!dest.exists) throw new Error(`Could not copy ${fileName} into Emerald`);
      const info = await EmeraldPdf.getInfo(dest.uri);
      if (!info.pageCount) throw new Error(`${fileName} has no pages`);
      await documentsRepo.create(db(), {
        id,
        title: fileName.replace(/\.pdf$/i, ''),
        fileName,
        filePath: `${DOCS_DIR}/${id}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: dest.size ?? asset.size ?? 0,
        pageSizes: info.pages,
        courseId,
      });
      ids.push(id);
    } catch (e) {
      if (dest.exists) dest.delete();
      throw e;
    }
  }
  return ids;
}

/** Deletes the record (annotations and bookmarks cascade), the stored PDF and cached page images. */
export async function deleteDocument(doc: DocumentSummary): Promise<void> {
  await documentsRepo.remove(db(), doc.id);
  const file = new File(Paths.document, doc.filePath);
  if (file.exists) file.delete();
  const cache = new Directory(Paths.cache, 'pdf-pages', doc.id);
  if (cache.exists) cache.delete();
}

/** Renders (or reuses a cached render of) a page as an image file URI. */
export async function renderPageFile(doc: Pick<DocumentSummary, 'id' | 'filePath'>, pageIndex: number, pixelWidth: number): Promise<string> {
  if (!EmeraldPdf) throw new Error('PDF rendering is not available here');
  const out = new File(pageCacheDir(doc.id), `${pageIndex}-${pixelWidth}.jpg`);
  if (out.exists && (out.size ?? 0) > 0) return out.uri;
  const rendered = await EmeraldPdf.renderPage(documentUri(doc), pageIndex, pixelWidth, out.uri);
  return rendered.uri;
}

/** Loads a rendered page as a Skia image for the ink surface. */
export async function loadPageImage(doc: Pick<DocumentSummary, 'id' | 'filePath'>, pageIndex: number, pixelWidth: number): Promise<SkImage | null> {
  const uri = await renderPageFile(doc, pageIndex, pixelWidth);
  const data = await Skia.Data.fromURI(uri);
  return Skia.Image.MakeImageFromEncoded(data);
}

/**
 * Extracts and caches text for every page so the document can be searched.
 * Calls `onProgress` as pages finish. Returns the final status.
 */
export async function indexDocumentText(
  doc: Pick<DocumentSummary, 'id' | 'filePath' | 'pageCount'>,
  onProgress?: (done: number, total: number) => void,
): Promise<'indexed' | 'none' | 'unsupported'> {
  if (!EmeraldPdf) return 'unsupported';
  const existing = await documentsRepo.getPageText(db(), doc.id);
  let any = [...existing.values()].some((t) => t.trim().length > 0);
  for (let i = 0; i < doc.pageCount; i++) {
    if (existing.has(i)) {
      onProgress?.(i + 1, doc.pageCount);
      continue;
    }
    const r = await EmeraldPdf.extractText(documentUri(doc), i);
    if (!r.supported) {
      await documentsRepo.setTextStatus(db(), doc.id, 'unsupported');
      return 'unsupported';
    }
    await documentsRepo.savePageText(db(), doc.id, i, r.text);
    if (r.text.trim()) any = true;
    onProgress?.(i + 1, doc.pageCount);
  }
  const status = any ? 'indexed' : 'none';
  await documentsRepo.setTextStatus(db(), doc.id, status);
  return status;
}
