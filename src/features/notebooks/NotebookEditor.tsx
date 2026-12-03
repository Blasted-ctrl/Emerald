import { useRouter } from 'expo-router';
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Bookmark,
  Camera,
  Columns2,
  Network,
  Copy,
  EyeOff,
  FileDown,
  FolderOpen,
  ImagePlus,
  Images,
  Link2,
  PanelRight,
  Pencil,
  Plus,
  Settings2,
  Sparkles,
  Trash,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Linking, StyleSheet, View } from 'react-native';

import { IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { closedNotesRepo } from '@/database/repositories/closedNotes';
import {
  normalizeUrl,
  noteLinksRepo,
  type LinkRegion,
  type ResolvedLink,
} from '@/database/repositories/noteLinks';
import {
  notebooksRepo,
  type NotebookPage,
  type NotebookSummary,
} from '@/database/repositories/notebooks';
import {
  outlineLabel,
  pageBookmarksRepo,
  type PageBookmark,
} from '@/database/repositories/pageBookmarks';
import { recallRepo } from '@/database/repositories/recall';
import { suggestionsRepo, type Suggestion } from '@/database/repositories/suggestions';
import { AskPanel, type CapturedSelection } from '@/features/ask/AskPanel';
import { anchorFromBounds, markersForPage } from '@/features/ask/layer';
import { SuggestionLayer } from '@/features/ask/SuggestionLayer';
import { useLiveAssist } from '@/features/ask/useLiveAssist';
import { exportNotebookPdf } from '@/features/export/pdfExport';
import type { SourceRef } from '@/features/sources/citations';
import { useLayout } from '@/hooks/useLayout';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconStroke, radius, space } from '@/theme/tokens';

import { EditorHeader } from '../editor/EditorHeader';
import { importImage, pickImage, type ImageSource } from '../ink/imageImport';
import { InkToolbar } from '../ink/InkToolbar';
import {
  InkSurface,
  type InkSurfaceHandle,
  type InkSurfaceState,
  type SurfacePageSpec,
} from '../ink/surface/InkSurface';
import { PAPER_TEMPLATES } from '../ink/types';
import {
  COVER_PAD,
  isDue,
  coverAt,
  RecallBanner,
  RecallLayer,
  RecallRateBar,
} from '../recall/RecallLayer';
import { EditorOverlayHost, type EditorOverlay } from './editor/EditorOverlays';
import { LinkLayer, linkHotspots } from './editor/LinkLayer';
import { EmbedLayer } from './embeds/EmbedLayer';
import { useNotebookEmbeds } from './embeds/useNotebookEmbeds';
import { PagePreview } from './PaperPreview';

type Props = {
  notebookId: string;
  /** Inside split view: compact header, no back button. */
  embedded?: boolean;
  /** Open straight into recall practice (from the Flashcards due list). */
  startInRecall?: boolean;
  /** Page to open at. Without one the editor returns to the page it was last closed on. */
  initialPage?: number;
};

/** Padding around a lasso selection when it becomes a link region. */
const LINK_PAD = 6;

/** Full notebook editor: header, tools, the page surface and the page panel. */
export function NotebookEditor({ notebookId, embedded, startInRecall, initialPage }: Props) {
  const router = useRouter();
  const { colors } = useTheme();
  const { isTablet } = useLayout();
  const surface = useRef<InkSurfaceHandle>(null);
  const imageButton = useRef<ComponentRef<typeof View>>(null);
  const [state, setState] = useState<InkSurfaceState>({
    canUndo: false,
    canRedo: false,
    hasSelection: false,
    currentPage: 0,
    inkVersion: 0,
  });
  const [panelOpen, setPanelOpen] = useState(isTablet && !embedded);
  const [exporting, setExporting] = useState(false);
  const [inserting, setInserting] = useState(false);
  const [practising, setPractising] = useState(!!startInRecall);
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [active, setActive] = useState<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [askSelection, setAskSelection] = useState<CapturedSelection | null>(null);
  const [activeSuggestion, setActiveSuggestion] = useState<string | null>(null);
  const [dialog, setDialog] = useState<EditorOverlay | null>(null);
  // Due state only matters while practising; tick once a minute then.
  const now = useNow(60_000, practising);

  const notebook = useQuery(
    async () => {
      const nb = await notebooksRepo.get(db(), notebookId);
      if (nb) await notebooksRepo.markOpened(db(), notebookId);
      return nb;
    },
    ['notebooks'],
    [notebookId],
  );
  const pagesQ = useQuery(
    () => notebooksRepo.listPages(db(), notebookId),
    ['notebooks'],
    [notebookId],
  );
  const pages = pagesQ.data;
  // Read once: the surface only uses its initial page when it mounts.
  const startPageQ = useQuery(
    () =>
      initialPage != null
        ? Promise.resolve(initialPage)
        : closedNotesRepo.lastPage(db(), notebookId),
    [],
    [notebookId, initialPage],
  );
  const coversQ = useQuery(
    () => recallRepo.forNotebook(db(), notebookId),
    ['recall'],
    [notebookId],
  );
  const covers = useMemo(() => coversQ.data ?? [], [coversQ.data]);
  const coversByPage = useMemo(() => {
    const m = new Map<string, typeof covers>();
    for (const c of covers) m.set(c.pageId, [...(m.get(c.pageId) ?? []), c]);
    return m;
  }, [covers]);
  const linksQ = useQuery(
    async () => {
      const [outgoing, backlinks] = await Promise.all([
        noteLinksRepo.outgoing(db(), notebookId),
        noteLinksRepo.backlinksToNotebook(db(), notebookId),
      ]);
      return { outgoing, backlinks };
    },
    ['links', 'notebooks', 'documents'],
    [notebookId],
  );
  const bookmarksQ = useQuery(
    () => pageBookmarksRepo.forNotebook(db(), notebookId),
    ['links', 'notebooks'],
    [notebookId],
  );

  const linkLayout = useMemo(() => {
    const list = pages ?? [];
    return linkHotspots(
      linksQ.data?.outgoing ?? [],
      new Map(list.map((p, i) => [p.id, i])),
      list.map((p) => p.width),
    );
  }, [pages, linksQ.data]);
  const embeds = useNotebookEmbeds(notebookId, pages);
  const embedsByPage = embeds.byPage;
  const hotspots = useMemo(() => [...linkLayout.hotspots, ...embeds.hotspots], [linkLayout.hotspots, embeds.hotspots]);

  // Remember the page this notebook was left on, for "Recently closed" and for reopening.
  const lastPage = useRef(-1);
  useEffect(() => {
    lastPage.current = state.currentPage;
  }, [state.currentPage]);
  useEffect(
    () => () => {
      const page = lastPage.current;
      if (page < 0) return;
      mutate(['links'], () => closedNotesRepo.record(db(), notebookId, page)).catch(() => {
        // The notebook may have been deleted while open; nothing to remember then.
      });
    },
    [notebookId],
  );

  const suggestionsQ = useQuery(
    () => suggestionsRepo.forNotebook(db(), notebookId),
    ['suggestions'],
    [notebookId],
  );
  const suggestions = useMemo(() => suggestionsQ.data ?? [], [suggestionsQ.data]);
  // Suggestions sit in their own layer over the ink and never change it.
  const markersFor = useCallback(
    (page: NotebookPage) => markersForPage(suggestions, page.id, page, activeSuggestion),
    [suggestions, activeSuggestion],
  );

  const onPageTap = useCallback(
    (index: number, x: number, y: number) => {
      const page = pagesQ.data?.[index];
      if (!page) return;
      // Page taps only arrive in recall practice, where suggestions are hidden.
      const hit = coverAt(coversByPage.get(page.id) ?? [], x, y);
      if (!hit) return;
      setRevealed((r) => new Set(r).add(hit.id));
      setActive(hit.id);
    },
    [pagesQ.data, coversByPage],
  );
  const overlay = useCallback(
    (i: number) => {
      const page = pagesQ.data?.[i];
      if (!page) return null;
      const list = coversByPage.get(page.id);
      // Links and suggestions stay out of the way during practice so a tap always reveals.
      const markers = practising ? [] : markersFor(page);
      const links = practising ? undefined : linkLayout.byPage.get(i);
      const placed = practising ? undefined : embedsByPage.get(i);
      if (!list?.length && !markers.length && !links?.length && !placed?.length) return null;
      return (
        <>
          {list?.length ? <RecallLayer covers={list} practising={practising} revealed={revealed} now={now} /> : null}
          {placed?.length ? <EmbedLayer items={placed} /> : null}
          {links?.length ? <LinkLayer items={links} /> : null}
          {markers.length ? <SuggestionLayer markers={markers} /> : null}
        </>
      );
    },
    [pagesQ.data, coversByPage, practising, revealed, now, markersFor, linkLayout, embedsByPage],
  );

  const openLink = useCallback(
    (link: ResolvedLink, fromBacklink: boolean) => {
      if (fromBacklink) {
        if (link.sourceNotebookId === notebookId) surface.current?.scrollToPage(link.sourcePageIndex);
        else router.push(`/notebook/${link.sourceNotebookId}?page=${link.sourcePageIndex}`);
        return;
      }
      if (link.missing) {
        showToast({ message: 'What this linked to no longer exists' });
        return;
      }
      const t = link.target;
      if (t.kind === 'url') {
        const url = normalizeUrl(t.url);
        if (url) Linking.openURL(url).catch((e) => showError(e, "Couldn't open the link"));
        return;
      }
      if (t.kind === 'document') {
        router.push(
          link.targetPageIndex != null
            ? `/document/${t.id}?page=${link.targetPageIndex}`
            : `/document/${t.id}`,
        );
        return;
      }
      const target = link.targetNotebookId;
      if (!target) return;
      const page = t.kind === 'page' ? (link.targetPageIndex ?? 0) : null;
      if (target === notebookId) {
        if (page != null) surface.current?.scrollToPage(page);
        return;
      }
      router.push(page != null ? `/notebook/${target}?page=${page}` : `/notebook/${target}`);
    },
    [notebookId, router],
  );

  const outgoingLinks = linksQ.data?.outgoing;
  const onEmbedTap = embeds.onTap;
  const onHotspotTap = useCallback(
    (id: string) => {
      if (onEmbedTap(id)) return;
      const link = outgoingLinks?.find((l) => l.id === id);
      if (link) openLink(link, false);
    },
    [outgoingLinks, openLink, onEmbedTap],
  );

  const live = useLiveAssist({
    notebookId,
    pages: pagesQ.data,
    currentPage: state.currentPage,
    inkVersion: state.inkVersion,
    paused: practising,
  });

  const specs = useMemo<SurfacePageSpec[]>(
    () =>
      (pages ?? []).map((p) => ({
        key: p.id,
        width: p.width,
        height: p.height,
        target: { kind: 'notebook', pageId: p.id },
        background: { kind: 'paper', template: p.template },
      })),
    [pages],
  );

  const nb = notebook.data;
  if (notebook.loading || !pages || startPageQ.data == null)
    return <View style={{ flex: 1, backgroundColor: colors.chrome }} />;
  if (!nb) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <EditorHeader title="Notebook not found" embedded={embedded} />
      </View>
    );
  }

  const current = pages[state.currentPage];
  const activeCover = practising && active ? covers.find((c) => c.id === active) : undefined;
  const dueCount = covers.filter((c) => isDue(c, now)).length;
  const bookmarks = bookmarksQ.data ?? [];
  const startPage = Math.min(Math.max(0, startPageQ.data), Math.max(0, pages.length - 1));

  const togglePractice = () => {
    surface.current?.clearSelection();
    setRevealed(new Set());
    setActive(null);
    setPractising((p) => !p);
  };

  const coverSelection = async () => {
    const sel = surface.current?.selectionBounds();
    const page = sel ? pages[sel.pageIndex] : undefined;
    if (!sel || !page) return;
    const { minX, minY, maxX, maxY } = sel.bbox;
    const x = Math.max(0, minX - COVER_PAD);
    const y = Math.max(0, minY - COVER_PAD);
    try {
      await mutate(['recall'], () =>
        recallRepo.create(db(), {
          notebookId,
          pageId: page.id,
          x,
          y,
          width: Math.min(page.width, maxX + COVER_PAD) - x,
          height: Math.min(page.height, maxY + COVER_PAD) - y,
        }),
      );
      surface.current?.clearSelection();
      showToast({ message: 'Covered. Open Recall practice to test yourself on it.' });
    } catch (e) {
      showError(e);
    }
  };

  const openAsk = (selection: CapturedSelection | null) => {
    setAskSelection(selection);
    setAskOpen(true);
    if (!isTablet) setPanelOpen(false);
  };

  const askAboutSelection = () => {
    const sel = surface.current?.selectionBounds();
    const page = sel ? pages[sel.pageIndex] : undefined;
    if (!sel || !page) return;
    openAsk({ pageIndex: sel.pageIndex, pageId: page.id, anchor: anchorFromBounds(sel.bbox, page) });
  };

  const activateSuggestion = (s: Suggestion) => {
    setActiveSuggestion(s.id);
    const index = s.pageId ? pages.findIndex((p) => p.id === s.pageId) : -1;
    if (index >= 0) surface.current?.scrollToPage(index);
  };

  /** A citation of this notebook scrolls to the page instead of opening it again. */
  const openRef = (ref: SourceRef) => {
    if (ref.kind !== 'notebook' || ref.refId !== notebookId) return false;
    surface.current?.scrollToPage(Math.min(pages.length - 1, Math.max(0, ref.pageIndex)));
    if (!isTablet) setAskOpen(false);
    return true;
  };

  const rate = async (id: string, grade: 1 | 2 | 3 | 4) => {
    try {
      await mutate(['recall'], () => recallRepo.review(db(), id, grade));
      setActive(null);
    } catch (e) {
      showError(e);
    }
  };

  const removeCover = async (id: string) => {
    const ok = await confirm({
      title: 'Remove this cover?',
      message: 'The ink underneath stays. Only the practice cover and its schedule are removed.',
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    await mutate(['recall'], () => recallRepo.remove(db(), id)).catch(showError);
    setActive(null);
  };

  const addPage = async () => {
    try {
      const after = current?.position ?? pages.length - 1;
      await mutate(['notebooks'], () =>
        notebooksRepo.addPage(db(), notebookId, current?.template ?? nb.paperTemplate, after),
      );
      requestAnimationFrame(() =>
        surface.current?.scrollToPage(Math.min(pages.length, state.currentPage + 1)),
      );
    } catch (e) {
      showError(e);
    }
  };

  const doExport = async () => {
    setExporting(true);
    try {
      await exportNotebookPdf(nb, pages);
    } catch (e) {
      showError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const insertImageFrom = async (source: ImageSource) => {
    setInserting(true);
    try {
      const picked = await pickImage(source);
      if (!picked) return;
      const image = await importImage(picked.uri, picked.mimeType);
      if (!surface.current?.insertImage(image.file, image.width, image.height)) {
        showToast({ message: "Couldn't place the image. Scroll to a page and try again." });
      }
    } catch (e) {
      showError(e, "Couldn't insert the image");
    } finally {
      setInserting(false);
    }
  };

  const openImageMenu = () => {
    imageButton.current?.measureInWindow((x, y, width, height) =>
      setDialog({
        type: 'menu',
        anchor: { x, y, width, height },
        entries: [
          { key: 'library', label: 'From photos', icon: Images, onPress: () => insertImageFrom('library') },
          { key: 'camera', label: 'Take a photo', icon: Camera, onPress: () => insertImageFrom('camera') },
          { key: 'files', label: 'From files', icon: FolderOpen, onPress: () => insertImageFrom('files') },
        ],
      }),
    );
  };

  const openLinkDialog = (pageId: string, region: LinkRegion | null) =>
    setDialog({
      type: 'link',
      notebookId,
      title: region ? 'Link the selection' : 'Link this page',
      onSubmit: async (target, label) => {
        await mutate(['links'], () =>
          noteLinksRepo.create(db(), {
            sourceNotebookId: notebookId,
            sourcePageId: pageId,
            region,
            target,
            label,
          }),
        );
        if (region) surface.current?.clearSelection();
        showToast({ message: 'Link added. Tap its badge to follow it.' });
      },
    });

  const linkSelection = () => {
    const sel = surface.current?.selectionBounds();
    const page = sel ? pages[sel.pageIndex] : undefined;
    if (!sel || !page) return;
    const { minX, minY, maxX, maxY } = sel.bbox;
    const x = Math.max(0, minX - LINK_PAD);
    const y = Math.max(0, minY - LINK_PAD);
    openLinkDialog(page.id, {
      x,
      y,
      width: Math.max(1, Math.min(page.width, maxX + LINK_PAD) - x),
      height: Math.max(1, Math.min(page.height, maxY + LINK_PAD) - y),
    });
  };

  const showLinks = () =>
    setDialog({
      type: 'links',
      outgoing: linksQ.data?.outgoing ?? [],
      backlinks: linksQ.data?.backlinks ?? [],
      onOpen: openLink,
      onRemove: (l) => mutate(['links'], () => noteLinksRepo.remove(db(), l.id)),
      onAddPageLink: () => {
        if (current) openLinkDialog(current.id, null);
      },
    });

  const renameBookmark = (b: PageBookmark) =>
    setDialog({
      type: 'prompt',
      title: 'Bookmark title',
      label: 'Title',
      initial: b.title,
      placeholder: `Page ${b.pageIndex + 1}`,
      confirmLabel: 'Save',
      allowEmpty: true,
      onSubmit: (title) => mutate(['links'], () => pageBookmarksRepo.set(db(), b.pageId, title)),
    });

  return (
    <View style={{ flex: 1, backgroundColor: colors.chrome }}>
      <EditorHeader
        embedded={embedded}
        title={nb.title}
        subtitle={`Page ${Math.min(pages.length, state.currentPage + 1)} of ${pages.length}`}
        courseColor={nb.courseColor}
        actions={
          <>
            <IconButton
              icon={EyeOff}
              label={practising ? 'Stop recall practice' : 'Recall practice'}
              selected={practising}
              onPress={togglePractice}
            />
            <IconButton
              icon={Sparkles}
              label={askOpen ? 'Hide Ask Emerald' : 'Ask Emerald'}
              selected={askOpen}
              disabled={practising}
              onPress={() => (askOpen ? setAskOpen(false) : openAsk(null))}
            />
            <IconButton
              icon={Plus}
              label="Add page after this one"
              onPress={addPage}
              disabled={practising}
            />
            <View ref={imageButton} collapsable={false}>
              <IconButton
                icon={ImagePlus}
                label="Insert image"
                onPress={openImageMenu}
                disabled={practising || inserting}
              />
            </View>
            <IconButton
              icon={Blocks}
              label="Place a lesson, Lab experiment, formula or deck on this page"
              onPress={() => current && embeds.openPicker(current.id)}
              disabled={practising || !current}
            />
            <IconButton
              icon={FileDown}
              label="Export as PDF"
              onPress={doExport}
              disabled={exporting}
            />
            <IconButton
              icon={Network}
              label="Connections in this note"
              onPress={() => router.push({ pathname: '/connections', params: { from: `notebook:${notebookId}` } })}
            />
            {!embedded && isTablet ? (
              <IconButton
                icon={Columns2}
                label="Open beside a document"
                onPress={() =>
                  router.push({ pathname: '/split', params: { left: `notebook:${notebookId}` } })
                }
              />
            ) : null}
            <IconButton
              icon={Settings2}
              label="Notebook details"
              onPress={() =>
                router.push({ pathname: '/notebook-form', params: { id: notebookId } })
              }
            />
            <IconButton
              icon={PanelRight}
              label={panelOpen ? 'Hide pages' : 'Show pages'}
              selected={panelOpen}
              onPress={() => setPanelOpen((o) => !o)}
            />
          </>
        }
      />
      {practising ? (
        <View style={styles.bannerWrap}>
          <RecallBanner total={covers.length} due={dueCount} onExit={togglePractice} />
        </View>
      ) : (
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
            onLinkSelection={linkSelection}
            onCoverSelection={coverSelection}
            onAskSelection={askAboutSelection}
          />
          {/* Quiet while writing: only say something when a check runs or cannot run. */}
          {live.enabled && (live.status.state === 'checking' || live.status.state === 'limited' || live.status.state === 'blocked') ? (
            <Text variant="caption" tone={live.status.state === 'blocked' ? 'warning' : 'muted'} style={styles.liveStatus} numberOfLines={2}>
              {live.status.state === 'checking'
                ? 'Live check: looking over what you just wrote'
                : live.status.state === 'limited'
                  ? 'Live check: hourly limit reached, paused for now'
                  : `Live check paused: ${live.status.reason}`}
            </Text>
          ) : null}
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.stage}>
          <InkSurface
            ref={surface}
            pages={specs}
            initialPage={startPage}
            readOnly={practising}
            onStateChange={setState}
            overlay={covers.length || suggestions.length || hotspots.length ? overlay : undefined}
            onPageTap={onPageTap}
            hotspots={practising ? undefined : hotspots}
            onHotspotTap={onHotspotTap}
          />
          {activeCover ? (
            <RecallRateBar
              cover={activeCover}
              onRate={(g) => rate(activeCover.id, g)}
              onRemove={() => removeCover(activeCover.id)}
            />
          ) : null}
        </View>
        {panelOpen ? (
          <PagePanel
            pages={pages}
            notebook={nb}
            current={state.currentPage}
            surface={surface}
            overlay={!isTablet}
            bookmarks={bookmarks}
            linkCount={(linksQ.data?.outgoing.length ?? 0) + (linksQ.data?.backlinks.length ?? 0)}
            onShowLinks={showLinks}
            onRenameBookmark={renameBookmark}
            onClose={() => setPanelOpen(false)}
          />
        ) : null}
        {askOpen && !practising ? (
          <AskPanel
            // A new selection starts a fresh composer.
            key={askSelection ? `${askSelection.pageId}:${askSelection.anchor.x}:${askSelection.anchor.y}` : 'none'}
            notebookId={notebookId}
            currentPage={state.currentPage}
            currentPageId={current?.id ?? null}
            selection={askSelection}
            suggestions={suggestions}
            activeId={activeSuggestion}
            overlay={!isTablet}
            onActivate={activateSuggestion}
            onOpenRef={openRef}
            onClose={() => setAskOpen(false)}
          />
        ) : null}
      </View>
      <EditorOverlayHost overlay={dialog} onClose={() => setDialog(null)} />
      {embeds.element}
    </View>
  );
}

function PagePanel({
  pages,
  notebook,
  current,
  surface,
  overlay,
  bookmarks,
  linkCount,
  onShowLinks,
  onRenameBookmark,
  onClose,
}: {
  pages: NotebookPage[];
  notebook: NotebookSummary;
  current: number;
  surface: React.RefObject<InkSurfaceHandle | null>;
  overlay: boolean;
  bookmarks: readonly PageBookmark[];
  linkCount: number;
  onShowLinks: () => void;
  onRenameBookmark: (b: PageBookmark) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const page = pages[current];
  const marked = useMemo(() => new Map(bookmarks.map((b) => [b.pageId, b])), [bookmarks]);
  const bookmark = page ? marked.get(page.id) : undefined;

  const run = (fn: () => Promise<unknown>, after?: () => void) =>
    mutate(['notebooks'], fn)
      .then(() => after && requestAnimationFrame(after))
      .catch(showError);

  const goTo = (index: number) => {
    surface.current?.scrollToPage(index);
    if (overlay) onClose();
  };

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.background, borderLeftColor: colors.hairline },
        overlay && styles.panelOverlay,
      ]}
    >
      <FlatList
        data={pages}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: space[3], gap: space[3] }}
        initialNumToRender={8}
        windowSize={5}
        ListHeaderComponent={
          bookmarks.length ? (
            <View
              accessibilityRole="list"
              accessibilityLabel="Outline"
              style={[styles.outline, { borderBottomColor: colors.hairline }]}
            >
              <Text variant="caption" tone="muted">
                Outline
              </Text>
              {bookmarks.map((b) => (
                <PressableScale
                  key={b.pageId}
                  static
                  accessibilityRole="button"
                  accessibilityLabel={`${outlineLabel(b)}, page ${b.pageIndex + 1}`}
                  onPress={() => goTo(b.pageIndex)}
                  style={({ pressed }) => [
                    styles.outlineRow,
                    { backgroundColor: pressed ? colors.raised : 'transparent' },
                  ]}
                >
                  <Text
                    variant="small"
                    tone={b.pageIndex === current ? 'accent' : 'primary'}
                    numberOfLines={1}
                    style={{ flex: 1 }}
                  >
                    {outlineLabel(b)}
                  </Text>
                  <Text variant="mono" tone="muted">
                    {b.pageIndex + 1}
                  </Text>
                </PressableScale>
              ))}
            </View>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <PressableScale
            static
            accessibilityRole="button"
            accessibilityLabel={`Page ${index + 1}${marked.has(item.id) ? ', bookmarked' : ''}`}
            accessibilityState={{ selected: index === current }}
            onPress={() => goTo(index)}
            style={styles.thumb}
          >
            <Thumb page={item} surface={surface} selected={index === current} />
            <View style={styles.thumbLabel}>
              {marked.has(item.id) ? (
                <Bookmark size={12} color={colors.accent} fill={colors.accent} strokeWidth={iconStroke} />
              ) : null}
              <Text variant="mono" tone={index === current ? 'accent' : 'muted'}>
                {index + 1}
              </Text>
            </View>
          </PressableScale>
        )}
      />
      {page ? (
        <View style={[styles.pageActions, { borderTopColor: colors.hairline }]}>
          <Text variant="caption" tone="muted">
            Page {current + 1}
          </Text>
          <View style={styles.row}>
            <IconButton
              icon={ArrowUp}
              label="Move page up"
              size={36}
              disabled={current === 0}
              onPress={() =>
                run(
                  () => notebooksRepo.movePage(db(), page.id, current - 1),
                  () => surface.current?.scrollToPage(current - 1),
                )
              }
            />
            <IconButton
              icon={ArrowDown}
              label="Move page down"
              size={36}
              disabled={current >= pages.length - 1}
              onPress={() =>
                run(
                  () => notebooksRepo.movePage(db(), page.id, current + 1),
                  () => surface.current?.scrollToPage(current + 1),
                )
              }
            />
            <IconButton
              icon={Copy}
              label="Duplicate page"
              size={36}
              onPress={() =>
                run(
                  () => notebooksRepo.duplicatePage(db(), page.id),
                  () => showToast({ message: `Page ${current + 1} duplicated` }),
                )
              }
            />
            <IconButton
              icon={Trash}
              label="Delete page"
              tone="danger"
              size={36}
              disabled={pages.length <= 1}
              onPress={async () => {
                const ok = await confirm({
                  title: `Delete page ${current + 1}?`,
                  message: `Everything written on this page of ${notebook.title} will be deleted. This cannot be undone.`,
                  confirmLabel: 'Delete page',
                  destructive: true,
                });
                if (ok) run(() => notebooksRepo.deletePage(db(), page.id));
              }}
            />
          </View>
          <View style={styles.row}>
            <IconButton
              icon={Bookmark}
              label={bookmark ? 'Remove bookmark' : 'Bookmark this page'}
              size={36}
              selected={!!bookmark}
              onPress={() =>
                mutate(['links'], () => pageBookmarksRepo.toggle(db(), page.id)).catch(showError)
              }
            />
            <IconButton
              icon={Pencil}
              label="Rename bookmark"
              size={36}
              disabled={!bookmark}
              onPress={() => bookmark && onRenameBookmark(bookmark)}
            />
            <IconButton
              icon={Link2}
              label={linkCount ? `Links (${linkCount})` : 'Links'}
              size={36}
              selected={linkCount > 0}
              onPress={onShowLinks}
            />
          </View>
          <View style={styles.templates}>
            {PAPER_TEMPLATES.map((t) => (
              <PressableScale
                key={t.id}
                accessibilityRole="radio"
                accessibilityLabel={`${t.label} paper`}
                accessibilityState={{ selected: page.template === t.id }}
                onPress={() => run(() => notebooksRepo.setPageTemplate(db(), page.id, t.id))}
                style={[
                  styles.templateChip,
                  {
                    backgroundColor: page.template === t.id ? colors.accentSoft : 'transparent',
                    borderColor: page.template === t.id ? colors.accent : colors.hairline,
                  },
                ]}
              >
                <Text variant="caption" tone={page.template === t.id ? 'accent' : 'secondary'}>
                  {t.label}
                </Text>
              </PressableScale>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Uses the live in-memory ink when the page is loaded, otherwise just the paper. */
function Thumb({
  page,
  surface,
  selected,
}: {
  page: NotebookPage;
  surface: React.RefObject<InkSurfaceHandle | null>;
  selected: boolean;
}) {
  const picture = surface.current?.controller.state(page.id)?.picture ?? null;
  return <PagePreview template={page.template} ink={picture} width={112} selected={selected} />;
}

const styles = StyleSheet.create({
  toolbarWrap: { paddingHorizontal: space[3], paddingVertical: space[2] },
  liveStatus: { paddingTop: space[1], paddingHorizontal: space[1] },
  bannerWrap: { paddingTop: space[2] },
  body: { flex: 1, flexDirection: 'row' },
  stage: { flex: 1 },
  panel: { width: 200, borderLeftWidth: StyleSheet.hairlineWidth },
  panelOverlay: { position: 'absolute', right: 0, top: 0, bottom: 0, zIndex: 5 },
  thumb: { alignItems: 'center', gap: space[1] },
  thumbLabel: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  outline: { gap: 2, paddingBottom: space[3], borderBottomWidth: StyleSheet.hairlineWidth },
  outlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 36,
    paddingHorizontal: space[1],
    borderRadius: radius.sm,
  },
  pageActions: { borderTopWidth: StyleSheet.hairlineWidth, padding: space[3], gap: space[2] },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  templates: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  templateChip: {
    paddingHorizontal: space[2],
    paddingVertical: space[1],
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
