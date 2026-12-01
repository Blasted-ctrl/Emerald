import { useRouter } from 'expo-router';
import { ArrowDown, ArrowUp, Columns2, Copy, FileDown, PanelRight, Plus, Settings2, Trash } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { notebooksRepo, type NotebookPage, type NotebookSummary } from '@/database/repositories/notebooks';
import { exportNotebookPdf } from '@/features/export/pdfExport';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { EditorHeader } from '../editor/EditorHeader';
import { InkToolbar } from '../ink/InkToolbar';
import { InkSurface, type InkSurfaceHandle, type InkSurfaceState, type SurfacePageSpec } from '../ink/surface/InkSurface';
import { PAPER_TEMPLATES } from '../ink/types';
import { PagePreview } from './PaperPreview';

type Props = {
  notebookId: string;
  /** Inside split view: compact header, no back button. */
  embedded?: boolean;
};

/** Full notebook editor: header, tools, the page surface and the page panel. */
export function NotebookEditor({ notebookId, embedded }: Props) {
  const router = useRouter();
  const { colors } = useTheme();
  const { isTablet } = useLayout();
  const surface = useRef<InkSurfaceHandle>(null);
  const [state, setState] = useState<InkSurfaceState>({ canUndo: false, canRedo: false, hasSelection: false, currentPage: 0, inkVersion: 0 });
  const [panelOpen, setPanelOpen] = useState(isTablet && !embedded);
  const [exporting, setExporting] = useState(false);

  const notebook = useQuery(
    async () => {
      const nb = await notebooksRepo.get(db(), notebookId);
      if (nb) await notebooksRepo.markOpened(db(), notebookId);
      return nb;
    },
    ['notebooks'],
    [notebookId],
  );
  const pagesQ = useQuery(() => notebooksRepo.listPages(db(), notebookId), ['notebooks'], [notebookId]);
  const pages = pagesQ.data;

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
  if (notebook.loading || !pages) return <View style={{ flex: 1, backgroundColor: colors.chrome }} />;
  if (!nb) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <EditorHeader title="Notebook not found" embedded={embedded} />
      </View>
    );
  }

  const current = pages[state.currentPage];

  const addPage = async () => {
    try {
      const after = current?.position ?? pages.length - 1;
      await mutate(['notebooks'], () => notebooksRepo.addPage(db(), notebookId, current?.template ?? nb.paperTemplate, after));
      requestAnimationFrame(() => surface.current?.scrollToPage(Math.min(pages.length, state.currentPage + 1)));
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.chrome }}>
      <EditorHeader
        embedded={embedded}
        title={nb.title}
        subtitle={`Page ${Math.min(pages.length, state.currentPage + 1)} of ${pages.length}`}
        courseColor={nb.courseColor}
        actions={
          <>
            <IconButton icon={Plus} label="Add page after this one" onPress={addPage} />
            <IconButton icon={FileDown} label="Export as PDF" onPress={doExport} disabled={exporting} />
            {!embedded && isTablet ? (
              <IconButton icon={Columns2} label="Open beside a document" onPress={() => router.push({ pathname: '/split', params: { left: `notebook:${notebookId}` } })} />
            ) : null}
            <IconButton icon={Settings2} label="Notebook details" onPress={() => router.push({ pathname: '/notebook-form', params: { id: notebookId } })} />
            <IconButton icon={PanelRight} label={panelOpen ? 'Hide pages' : 'Show pages'} selected={panelOpen} onPress={() => setPanelOpen((o) => !o)} />
          </>
        }
      />
      <View style={styles.toolbarWrap}>
        <InkToolbar
          canUndo={state.canUndo}
          canRedo={state.canRedo}
          hasSelection={state.hasSelection}
          onUndo={() => surface.current?.undo()}
          onRedo={() => surface.current?.redo()}
          onDeleteSelection={() => surface.current?.deleteSelection()}
          onRecolorSelection={(c) => surface.current?.recolorSelection(c)}
        />
      </View>
      <View style={styles.body}>
        <InkSurface ref={surface} pages={specs} onStateChange={setState} />
        {panelOpen ? (
          <PagePanel
            pages={pages}
            notebook={nb}
            current={state.currentPage}
            surface={surface}
            overlay={!isTablet}
            onClose={() => setPanelOpen(false)}
          />
        ) : null}
      </View>
    </View>
  );
}

function PagePanel({
  pages,
  notebook,
  current,
  surface,
  overlay,
  onClose,
}: {
  pages: NotebookPage[];
  notebook: NotebookSummary;
  current: number;
  surface: React.RefObject<InkSurfaceHandle | null>;
  overlay: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const page = pages[current];

  const run = (fn: () => Promise<unknown>, after?: () => void) =>
    mutate(['notebooks'], fn)
      .then(() => after && requestAnimationFrame(after))
      .catch(showError);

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
        renderItem={({ item, index }) => (
          <PressableScale
            static
            accessibilityRole="button"
            accessibilityLabel={`Page ${index + 1}`}
            accessibilityState={{ selected: index === current }}
            onPress={() => {
              surface.current?.scrollToPage(index);
              if (overlay) onClose();
            }}
            style={styles.thumb}
          >
            <Thumb page={item} surface={surface} selected={index === current} />
            <Text variant="mono" tone={index === current ? 'accent' : 'muted'}>
              {index + 1}
            </Text>
          </PressableScale>
        )}
      />
      {page ? (
        <View style={[styles.pageActions, { borderTopColor: colors.hairline }]}>
          <Text variant="caption" tone="muted">
            Page {current + 1}
          </Text>
          <View style={styles.row}>
            <IconButton icon={ArrowUp} label="Move page up" size={36} disabled={current === 0} onPress={() => run(() => notebooksRepo.movePage(db(), page.id, current - 1), () => surface.current?.scrollToPage(current - 1))} />
            <IconButton icon={ArrowDown} label="Move page down" size={36} disabled={current >= pages.length - 1} onPress={() => run(() => notebooksRepo.movePage(db(), page.id, current + 1), () => surface.current?.scrollToPage(current + 1))} />
            <IconButton icon={Copy} label="Duplicate page" size={36} onPress={() => run(() => notebooksRepo.duplicatePage(db(), page.id), () => showToast({ message: `Page ${current + 1} duplicated` }))} />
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
          <View style={styles.templates}>
            {PAPER_TEMPLATES.map((t) => (
              <PressableScale
                key={t.id}
                accessibilityRole="radio"
                accessibilityLabel={`${t.label} paper`}
                accessibilityState={{ selected: page.template === t.id }}
                onPress={() => run(() => notebooksRepo.setPageTemplate(db(), page.id, t.id))}
                style={[styles.templateChip, { backgroundColor: page.template === t.id ? colors.accentSoft : 'transparent', borderColor: page.template === t.id ? colors.accent : colors.hairline }]}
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
function Thumb({ page, surface, selected }: { page: NotebookPage; surface: React.RefObject<InkSurfaceHandle | null>; selected: boolean }) {
  const picture = surface.current?.controller.state(page.id)?.picture ?? null;
  return <PagePreview template={page.template} ink={picture} width={112} selected={selected} />;
}

const styles = StyleSheet.create({
  toolbarWrap: { paddingHorizontal: space[3], paddingVertical: space[2] },
  body: { flex: 1, flexDirection: 'row' },
  panel: { width: 200, borderLeftWidth: StyleSheet.hairlineWidth },
  panelOverlay: { position: 'absolute', right: 0, top: 0, bottom: 0, zIndex: 5 },
  thumb: { alignItems: 'center', gap: space[1] },
  pageActions: { borderTopWidth: StyleSheet.hairlineWidth, padding: space[3], gap: space[2] },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  templates: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  templateChip: { paddingHorizontal: space[2], paddingVertical: space[1], borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth },
});
