import { useRouter } from 'expo-router';
import { Bookmark, BookmarkCheck, Columns2, FileDown, Link2, Network, PanelRight, PenLine, Search, Settings2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, StyleSheet, TextInput, View } from 'react-native';

import { IconButton, PressableScale, SegmentedControl, Text } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo, searchPageText, type DocumentSummary } from '@/database/repositories/documents';
import { noteLinksRepo, type ResolvedLink } from '@/database/repositories/noteLinks';
import { exportAnnotatedPdf } from '@/features/export/pdfExport';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { indexDocumentText, loadPageImage, pdfSupported, renderPageFile } from '@/services/documents';
import { mutate } from '@/stores/dataStore';
import { showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';

import { EditorHeader } from '../editor/EditorHeader';
import { InkToolbar } from '../ink/InkToolbar';
import { InkSurface, type InkSurfaceHandle, type InkSurfaceState, type SurfacePageSpec } from '../ink/surface/InkSurface';
import { PAGE_WIDTH } from '../ink/types';

type PanelTab = 'pages' | 'bookmarks' | 'search';

export function DocumentViewer({
  documentId,
  embedded,
  initialPage,
}: {
  documentId: string;
  embedded?: boolean;
  /** 0-based page to open at (from a link); otherwise the last page read. */
  initialPage?: number;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const { isTablet } = useLayout();
  const surface = useRef<InkSurfaceHandle>(null);
  const [annotating, setAnnotating] = useState(false);
  const [panel, setPanel] = useState<PanelTab | null>(isTablet && !embedded ? 'pages' : null);
  const [state, setState] = useState<InkSurfaceState>({ canUndo: false, canRedo: false, hasSelection: false, currentPage: 0, inkVersion: 0 });
  const [exporting, setExporting] = useState(false);

  const docQ = useQuery(() => documentsRepo.get(db(), documentId), ['documents'], [documentId]);
  const bookmarks = useQuery(() => documentsRepo.listBookmarks(db(), documentId), ['documents'], [documentId]);
  const backlinks = useQuery(() => noteLinksRepo.backlinksToDocument(db(), documentId), ['links', 'notebooks'], [documentId]);
  const doc = docQ.data;

  const specs = useMemo<SurfacePageSpec[]>(
    () =>
      (doc?.pageSizes ?? []).map((s, i) => ({
        key: `${documentId}:${i}`,
        width: PAGE_WIDTH,
        height: Math.round((PAGE_WIDTH * s.height) / s.width),
        target: { kind: 'pdf', documentId, pageIndex: i },
        background: { kind: 'image' },
      })),
    [doc?.pageSizes, documentId],
  );

  const loadBackground = useCallback(
    (index: number, px: number) => (doc ? loadPageImage(doc, index, px) : Promise.resolve(null)),
    [doc],
  );

  // Remember the page for "continue where you left off".
  const currentPage = state.currentPage;
  useEffect(() => {
    const t = setTimeout(() => {
      documentsRepo.markOpened(db(), documentId, currentPage).catch(() => undefined);
    }, 800);
    return () => clearTimeout(t);
  }, [documentId, currentPage]);

  if (docQ.loading) return <View style={{ flex: 1, backgroundColor: colors.chrome }} />;
  if (!doc) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <EditorHeader title="Document not found" embedded={embedded} />
      </View>
    );
  }

  const bookmarked = bookmarks.data?.some((b) => b.pageIndex === currentPage) ?? false;

  const doExport = async () => {
    setExporting(true);
    try {
      const r = await exportAnnotatedPdf(doc);
      if (r.skippedRotated) showToast({ message: `${r.skippedRotated} rotated page(s) were exported without annotations` });
    } catch (e) {
      showError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.chrome }}>
      <EditorHeader
        embedded={embedded}
        title={doc.title}
        subtitle={`Page ${currentPage + 1} of ${doc.pageCount}`}
        courseColor={doc.courseColor}
        actions={
          <>
            <IconButton
              icon={PenLine}
              label={annotating ? 'Stop annotating' : 'Annotate'}
              selected={annotating}
              tone={annotating ? 'accent' : 'default'}
              onPress={() => setAnnotating((a) => !a)}
            />
            <IconButton
              icon={bookmarked ? BookmarkCheck : Bookmark}
              label={bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
              tone={bookmarked ? 'accent' : 'default'}
              onPress={() =>
                mutate(['documents'], () => documentsRepo.toggleBookmark(db(), documentId, currentPage, `Page ${currentPage + 1}`)).catch(showError)
              }
            />
            <IconButton icon={Search} label="Search in document" selected={panel === 'search'} onPress={() => setPanel((p) => (p === 'search' ? null : 'search'))} />
            <IconButton icon={FileDown} label="Export annotated PDF" disabled={exporting} onPress={doExport} />
            <IconButton icon={Network} label="Connections in this document" onPress={() => router.push({ pathname: '/connections', params: { from: `document:${documentId}` } })} />
            {!embedded && isTablet ? (
              <IconButton icon={Columns2} label="Open beside a notebook" onPress={() => router.push({ pathname: '/split', params: { left: `document:${documentId}` } })} />
            ) : null}
            <IconButton icon={Settings2} label="Document details" onPress={() => router.push({ pathname: '/document-form', params: { id: documentId } })} />
            <IconButton icon={PanelRight} label={panel ? 'Hide side panel' : 'Show pages'} selected={!!panel} onPress={() => setPanel((p) => (p ? null : 'pages'))} />
          </>
        }
      />
      {annotating ? (
        <View style={styles.toolbarWrap}>
          <InkToolbar
            canUndo={state.canUndo}
            canRedo={state.canRedo}
            hasSelection={state.hasSelection}
            onUndo={() => surface.current?.undo()}
            onRedo={() => surface.current?.redo()}
            onDeleteSelection={() => surface.current?.deleteSelection()}
            onRecolorSelection={(c) => surface.current?.recolorSelection(c)}
            onDuplicateSelection={() => surface.current?.duplicateSelection()}
            onRotateSelection={() => surface.current?.rotateSelection(Math.PI / 2)}
          />
        </View>
      ) : null}
      <View style={styles.body}>
        {pdfSupported ? (
          <InkSurface
            ref={surface}
            pages={specs}
            readOnly={!annotating}
            initialPage={Math.min(initialPage ?? doc.lastPage, Math.max(0, doc.pageCount - 1))}
            loadBackground={loadBackground}
            onStateChange={setState}
          />
        ) : (
          <View style={styles.unsupported}>
            <Text variant="body" tone="secondary" align="center">
              PDF pages render with Android&apos;s built-in renderer. Open this document in the Emerald app on your tablet.
            </Text>
          </View>
        )}
        {panel ? (
          <SidePanel
            doc={doc}
            tab={panel}
            onTab={setPanel}
            current={currentPage}
            bookmarks={bookmarks.data ?? []}
            backlinks={backlinks.data ?? []}
            onOpenBacklink={(l) => router.push(`/notebook/${l.sourceNotebookId}?page=${l.sourcePageIndex}`)}
            onGo={(i) => {
              surface.current?.scrollToPage(i);
              if (!isTablet) setPanel(null);
            }}
            overlay={!isTablet}
          />
        ) : null}
      </View>
    </View>
  );
}

function SidePanel({
  doc,
  tab,
  onTab,
  current,
  bookmarks,
  backlinks,
  onOpenBacklink,
  onGo,
  overlay,
}: {
  doc: DocumentSummary;
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  current: number;
  bookmarks: { pageIndex: number; label: string }[];
  backlinks: ResolvedLink[];
  onOpenBacklink: (link: ResolvedLink) => void;
  onGo: (index: number) => void;
  overlay: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.panel, { backgroundColor: colors.background, borderLeftColor: colors.hairline }, overlay && styles.panelOverlay]}>
      <View style={{ padding: space[3] }}>
        <SegmentedControl
          accessibilityLabel="Side panel"
          value={tab}
          onChange={onTab}
          options={[
            { value: 'pages', label: 'Pages' },
            { value: 'bookmarks', label: 'Marks' },
            { value: 'search', label: 'Find' },
          ]}
        />
      </View>
      {tab === 'pages' ? (
        <FlatList
          data={Array.from({ length: doc.pageCount }, (_, i) => i)}
          keyExtractor={(i) => String(i)}
          initialNumToRender={6}
          windowSize={5}
          contentContainerStyle={{ paddingHorizontal: space[3], paddingBottom: space[6], gap: space[3] }}
          renderItem={({ item }) => (
            <PressableScale static accessibilityRole="button" accessibilityLabel={`Page ${item + 1}`} onPress={() => onGo(item)} style={styles.thumb}>
              <PdfThumb doc={doc} index={item} selected={item === current} />
              <Text variant="mono" tone={item === current ? 'accent' : 'muted'}>
                {item + 1}
              </Text>
            </PressableScale>
          )}
        />
      ) : tab === 'bookmarks' ? (
        <View style={{ paddingHorizontal: space[3], gap: space[1] }}>
          {bookmarks.length ? (
            bookmarks.map((b) => (
              <PressableScale key={b.pageIndex} static accessibilityRole="button" accessibilityLabel={b.label} onPress={() => onGo(b.pageIndex)} style={styles.listRow}>
                <Bookmark size={16} color={colors.accent} strokeWidth={1.75} />
                <Text variant="body">{b.label || `Page ${b.pageIndex + 1}`}</Text>
              </PressableScale>
            ))
          ) : (
            <Text variant="small" tone="muted">
              Bookmark a page with the bookmark button in the header.
            </Text>
          )}
          {backlinks.filter((l) => !l.sourceTrashed).length ? (
            <View style={{ marginTop: space[4], gap: space[1] }}>
              <Text variant="caption" tone="muted">
                Linked from
              </Text>
              {backlinks
                .filter((l) => !l.sourceTrashed)
                .map((l) => (
                  <PressableScale
                    key={l.id}
                    static
                    accessibilityRole="button"
                    accessibilityLabel={`${l.sourceTitle}, page ${l.sourcePageIndex + 1}`}
                    onPress={() => onOpenBacklink(l)}
                    style={styles.listRow}
                  >
                    <Link2 size={16} color={colors.textSecondary} strokeWidth={1.75} />
                    <View style={{ flex: 1 }}>
                      <Text variant="body" numberOfLines={1}>
                        {l.sourceTitle}
                      </Text>
                      <Text variant="caption" tone="muted">
                        Page {l.sourcePageIndex + 1}
                        {l.targetPageIndex != null ? ` · links to page ${l.targetPageIndex + 1}` : ''}
                      </Text>
                    </View>
                  </PressableScale>
                ))}
            </View>
          ) : null}
        </View>
      ) : (
        <SearchPanel doc={doc} onGo={onGo} />
      )}
    </View>
  );
}

function PdfThumb({ doc, index, selected }: { doc: DocumentSummary; index: number; selected: boolean }) {
  const { colors } = useTheme();
  const [uri, setUri] = useState<string | null>(null);
  const size = doc.pageSizes[index];
  const width = 150;
  const height = size ? (width * size.height) / size.width : width * 1.414;
  useEffect(() => {
    if (!pdfSupported) return;
    let alive = true;
    renderPageFile(doc, index, 240)
      .then((u) => alive && setUri(u))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [doc, index]);
  return (
    <View style={{ borderWidth: 1, borderColor: selected ? colors.primary : colors.hairlineStrong, borderRadius: 4, padding: 1 }}>
      {uri ? <Image accessible={false} accessibilityIgnoresInvertColors source={{ uri }} style={{ width, height }} resizeMode="contain" /> : <View style={{ width, height, backgroundColor: '#FFFFFF' }} />}
    </View>
  );
}

function SearchPanel({ doc, onGo }: { doc: DocumentSummary; onGo: (i: number) => void }) {
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const texts = useQuery(() => documentsRepo.getPageText(db(), doc.id), ['documents'], [doc.id, status]);

  useEffect(() => {
    let alive = true;
    indexDocumentText(doc, (done, total) => alive && setProgress({ done, total }))
      .then((s) => alive && setStatus(s))
      .catch((e) => alive && setStatus(`error:${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [doc]);

  const results = texts.data ? searchPageText(texts.data, query) : [];

  return (
    <View style={{ flex: 1, paddingHorizontal: space[3], gap: space[2] }}>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search text"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Search in document"
        style={[styles.search, { color: colors.text, backgroundColor: colors.raised, borderColor: colors.hairline }]}
      />
      {status === 'unsupported' ? (
        <Text variant="small" tone="muted">
          Text search needs Android 15 or newer on this device.
        </Text>
      ) : status === 'none' ? (
        <Text variant="small" tone="muted">
          This PDF has no text layer (it may be scanned), so it cannot be searched.
        </Text>
      ) : status?.startsWith('error:') ? (
        <Text variant="small" tone="danger">
          {status.slice(6)}
        </Text>
      ) : !status && progress ? (
        <Text variant="mono" tone="muted">
          Indexing page {progress.done} of {progress.total}
        </Text>
      ) : null}
      <FlatList
        data={results}
        keyExtractor={(r) => String(r.pageIndex)}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <PressableScale static accessibilityRole="button" accessibilityLabel={`Page ${item.pageIndex + 1}`} onPress={() => onGo(item.pageIndex)} style={styles.result}>
            <Text variant="mono" tone="accent">
              Page {item.pageIndex + 1}
              {item.count > 1 ? `  ·  ${item.count} matches` : ''}
            </Text>
            <Text variant="small" tone="secondary" numberOfLines={3}>
              {item.snippet}
            </Text>
          </PressableScale>
        )}
        ListEmptyComponent={
          query.trim().length >= 2 && status === 'indexed' ? (
            <Text variant="small" tone="muted">
              No matches
            </Text>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  toolbarWrap: { paddingHorizontal: space[3], paddingVertical: space[2] },
  body: { flex: 1, flexDirection: 'row' },
  panel: { width: 248, borderLeftWidth: StyleSheet.hairlineWidth },
  panelOverlay: { position: 'absolute', right: 0, top: 0, bottom: 0, zIndex: 5 },
  thumb: { alignItems: 'center', gap: space[1] },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44 },
  search: { minHeight: 44, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: space[3], fontFamily: fontFamily.regular, fontSize: 15 },
  result: { paddingVertical: space[2], gap: 2 },
  unsupported: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[8] },
});
