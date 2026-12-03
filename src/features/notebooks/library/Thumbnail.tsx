import { Skia, type SkPicture } from '@shopify/react-native-skia';
import { FileText } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';

import { db } from '@/database/client';
import { inkRepo } from '@/database/repositories/ink';
import type { LibraryItem } from '@/database/repositories/notesLibrary';
import { pdfSupported, renderPageFile } from '@/services/documents';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke } from '@/theme/tokens';

import { drawStrokes, drawTexts } from '../../ink/skia';
import { A4_HEIGHT, PAGE_WIDTH } from '../../ink/types';
import { PagePreview } from '../PaperPreview';

/**
 * Small least-recently-used cache. Thumbnails are keyed by what they show
 * (page id plus its last change), so an edited page gets a fresh entry and
 * the old one ages out.
 */
class LruCache<V> {
  private map = new Map<string, V>();
  constructor(private readonly max: number) {}
  /** Reads without touching the order (safe during render). */
  peek(key: string): V | undefined {
    return this.map.get(key);
  }
  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, v: V) {
    this.map.delete(key);
    this.map.set(key, v);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }
}

/** Recorded first-page ink (vector pictures are small and redraw at any size). */
const inkCache = new LruCache<SkPicture | null>(300);
const inflight = new Map<string, Promise<SkPicture | null>>();
/** Rendered first pages of PDFs (files in the page cache on disk). */
const pdfCache = new LruCache<string>(400);

const inkKey = (item: LibraryItem) => `${item.firstPageId}:${item.firstPageUpdatedAt ?? 0}`;

function loadInk(item: LibraryItem): Promise<SkPicture | null> {
  const key = inkKey(item);
  let p = inflight.get(key);
  if (!p) {
    p = inkRepo
      .load(db(), { kind: 'notebook', pageId: item.firstPageId! })
      .then(({ strokes, texts }) => {
        if (!strokes.length && !texts.length) return null;
        const recorder = Skia.PictureRecorder();
        const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, PAGE_WIDTH, A4_HEIGHT));
        drawStrokes(canvas, strokes);
        drawTexts(canvas, texts);
        return recorder.finishRecordingAsPicture();
      })
      .then((pic) => {
        inkCache.set(key, pic);
        return pic;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/** First page of a notebook: its paper with the real ink on it. */
function NotebookThumb({ item, width }: { item: LibraryItem; width: number }) {
  const key = inkKey(item);
  const [loaded, setLoaded] = useState<{ key: string; picture: SkPicture | null } | null>(null);
  const cached = inkCache.peek(key);
  const picture = loaded?.key === key ? loaded.picture : (cached ?? null);

  useEffect(() => {
    if (!item.firstPageId || inkCache.peek(key) !== undefined) return;
    let alive = true;
    loadInk(item)
      .then((pic) => alive && setLoaded({ key, picture: pic }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [item, key]);

  return <PagePreview template={item.firstPageTemplate ?? item.paperTemplate ?? 'blank'} ink={picture} width={width} />;
}

/** First page of a PDF, rendered once into the on-disk page cache. */
function PdfThumb({ item, width }: { item: LibraryItem; width: number }) {
  const { colors } = useTheme();
  const [uri, setUri] = useState<string | null>(null);
  const shown = uri ?? pdfCache.peek(item.id) ?? null;
  const height = width * (item.firstPageAspect ?? 1.414);

  useEffect(() => {
    if (!pdfSupported || !item.filePath || pdfCache.peek(item.id)) return;
    let alive = true;
    renderPageFile({ id: item.id, filePath: item.filePath }, 0, 240)
      .then((u) => {
        pdfCache.set(item.id, u);
        if (alive) setUri(u);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [item.id, item.filePath]);

  return (
    <View style={{ width: width + 4, height: height + 4, padding: 1, borderRadius: 4, borderWidth: 1, borderColor: colors.hairlineStrong }}>
      {shown ? (
        <Image accessible={false} accessibilityIgnoresInvertColors source={{ uri: shown }} style={{ width, height, backgroundColor: '#FFFFFF' }} resizeMode="contain" />
      ) : (
        <View style={{ width, height, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' }}>
          <FileText size={iconSize.md} color={colors.textMuted} strokeWidth={iconStroke} />
        </View>
      )}
    </View>
  );
}

/** The item's first page, as large as fits in the box (4 points go to the frame). */
export function ItemThumbnail({ item, maxWidth, maxHeight }: { item: LibraryItem; maxWidth: number; maxHeight: number }) {
  const aspect = item.kind === 'notebook' ? A4_HEIGHT / PAGE_WIDTH : (item.firstPageAspect ?? 1.414);
  const width = Math.max(8, Math.floor(Math.min(maxWidth - 4, (maxHeight - 4) / aspect)));
  return item.kind === 'notebook' ? <NotebookThumb item={item} width={width} /> : <PdfThumb item={item} width={width} />;
}
