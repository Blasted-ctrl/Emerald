import * as ImagePicker from 'expo-image-picker';
import { BookOpen, Camera, FileText, ImageIcon, NotebookPen, Plus, ShieldCheck, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { Button, IconButton, PressableScale, TabStrip, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo, type DocumentSummary } from '@/database/repositories/documents';
import { notebooksRepo, type NotebookSummary } from '@/database/repositories/notebooks';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useAiConnection } from '@/services/ai/connection';
import { MAX_IMAGES, photoToDataUrl, summarize, type MaterialItem } from '@/services/ai/material';
import { showError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { formatPageRanges, parsePageRanges } from './pages';

export type MaterialPickerProps = {
  /** Current selection. */
  value: MaterialItem[];
  onChange: (items: MaterialItem[]) => void;
  /** Lists this course's documents and notebooks first. */
  courseId?: ID | null;
  /** Whether photos can be attached (camera or library). Default true. */
  allowPhotos?: boolean;
};

const itemKey = (it: MaterialItem, i: number) =>
  it.kind === 'document' ? `d:${it.documentId}` : it.kind === 'notebook' ? `n:${it.notebookId}` : `i:${i}`;

/**
 * Shows the selected material as removable chips plus an "Add material"
 * button that opens a picker for PDF pages, notebook pages and photos.
 */
export function MaterialPicker({ value, onChange, courseId = null, allowPhotos = true }: MaterialPickerProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const lines = summarize(value);
  return (
    <View style={styles.chips}>
      {value.map((it, i) => {
        const Icon = it.kind === 'document' ? FileText : it.kind === 'notebook' ? NotebookPen : ImageIcon;
        return (
          <View key={itemKey(it, i)} style={[styles.chip, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
            <Icon size={14} color={colors.textSecondary} strokeWidth={1.75} />
            <Text variant="small" numberOfLines={1} style={{ maxWidth: 320 }}>
              {lines[i]}
            </Text>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`Remove ${lines[i]}`}
              hitSlop={10}
              onPress={() => onChange(value.filter((_, j) => j !== i))}
            >
              <X size={14} color={colors.textMuted} strokeWidth={2} />
            </PressableScale>
          </View>
        );
      })}
      <Button label={value.length ? 'Add more' : 'Add material'} icon={Plus} size="sm" onPress={() => setOpen(true)} />
      {open ? (
        <PickerModal
          initial={value}
          courseId={courseId}
          allowPhotos={allowPhotos}
          onClose={() => setOpen(false)}
          onDone={(items) => {
            onChange(items);
            setOpen(false);
          }}
        />
      ) : null}
    </View>
  );
}

type Tab = 'documents' | 'notebooks' | 'photos';

function PickerModal({
  initial,
  courseId,
  allowPhotos,
  onClose,
  onDone,
}: {
  initial: MaterialItem[];
  courseId: ID | null;
  allowPhotos: boolean;
  onClose: () => void;
  onDone: (items: MaterialItem[]) => void;
}) {
  const { colors } = useTheme();
  const { isTablet } = useLayout();
  const [tab, setTab] = useState<Tab>('documents');
  const [items, setItems] = useState<MaterialItem[]>(initial);

  const upsert = (next: MaterialItem | null, match: (it: MaterialItem) => boolean) => {
    setItems((prev) => {
      const rest = prev.filter((it) => !match(it));
      return next ? [...rest, next] : rest;
    });
  };

  const tabs = [
    { value: 'documents' as const, label: 'PDFs', count: items.filter((i) => i.kind === 'document').length || undefined },
    { value: 'notebooks' as const, label: 'Notebooks', count: items.filter((i) => i.kind === 'notebook').length || undefined },
    ...(allowPhotos ? [{ value: 'photos' as const, label: 'Photos', count: items.filter((i) => i.kind === 'image').length || undefined }] : []),
  ];

  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={[styles.scrim, { backgroundColor: colors.scrim }]}>
        <View
          style={[
            styles.panel,
            { backgroundColor: colors.surface, borderColor: colors.hairline, width: isTablet ? 760 : '100%' },
          ]}
        >
          <View style={styles.header}>
            <Text variant="title" style={{ flex: 1 }}>
              Choose material
            </Text>
            <IconButton icon={X} label="Close" onPress={onClose} />
          </View>
          <View style={{ paddingHorizontal: space[4] }}>
            <TabStrip tabs={tabs} value={tab} onChange={setTab} />
          </View>
          <View style={{ flex: 1 }}>
            {tab === 'documents' ? (
              <DocumentsTab courseId={courseId} items={items} upsert={upsert} />
            ) : tab === 'notebooks' ? (
              <NotebooksTab courseId={courseId} items={items} upsert={upsert} />
            ) : (
              <PhotosTab items={items} setItems={setItems} />
            )}
          </View>
          <View style={[styles.footer, { borderTopColor: colors.hairline }]}>
            <Text variant="small" tone="secondary" style={{ flex: 1 }}>
              {items.length ? summarize(items).join(' · ') : 'Nothing selected'}
            </Text>
            <Button label="Cancel" variant="ghost" onPress={onClose} />
            <Button label="Use selection" variant="primary" onPress={() => onDone(items)} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function sortForCourse<T extends { courseId: ID | null }>(list: T[], courseId: ID | null): T[] {
  if (!courseId) return list;
  return [...list.filter((x) => x.courseId === courseId), ...list.filter((x) => x.courseId !== courseId)];
}

// ---- Documents --------------------------------------------------------------

function DocumentsTab({
  courseId,
  items,
  upsert,
}: {
  courseId: ID | null;
  items: MaterialItem[];
  upsert: (next: MaterialItem | null, match: (it: MaterialItem) => boolean) => void;
}) {
  const { data } = useQuery(() => documentsRepo.list(db()), ['documents']);
  const docs = useMemo(() => sortForCourse(data ?? [], courseId), [data, courseId]);
  const [openId, setOpenId] = useState<ID | null>(null);
  if (data && !docs.length) {
    return <Empty icon={FileText} text="No PDFs yet. Import them in Documents." />;
  }
  return (
    <ScrollView contentContainerStyle={styles.list}>
      {docs.map((doc) => {
        const selected = items.find((it): it is Extract<MaterialItem, { kind: 'document' }> => it.kind === 'document' && it.documentId === doc.id);
        return (
          <DocumentRow
            key={doc.id}
            doc={doc}
            pages={selected?.pages ?? []}
            expanded={openId === doc.id}
            onToggle={() => setOpenId(openId === doc.id ? null : doc.id)}
            onChange={(pages) =>
              upsert(
                pages.length ? { kind: 'document', documentId: doc.id, title: doc.title, pages } : null,
                (it) => it.kind === 'document' && it.documentId === doc.id,
              )
            }
          />
        );
      })}
    </ScrollView>
  );
}

function DocumentRow({
  doc,
  pages,
  expanded,
  onToggle,
  onChange,
}: {
  doc: DocumentSummary;
  pages: number[];
  expanded: boolean;
  onToggle: () => void;
  onChange: (pages: number[]) => void;
}) {
  const { colors } = useTheme();
  const { data: status } = useQuery(() => documentsRepo.textStatus(db(), doc.id), ['documents'], [doc.id]);
  const textNote =
    status === 'indexed'
      ? 'Text pages are sent as text'
      : status === 'none'
        ? 'Scanned: pages are sent as images'
        : status === 'unsupported'
          ? 'Text not readable on this Android version: pages are sent as images'
          : 'Open it once in Documents to index its text';
  return (
    <View style={[styles.row, { borderColor: pages.length ? colors.accent : colors.hairline, backgroundColor: colors.raised }]}>
      <PressableScale accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggle} style={styles.rowHead}>
        <FileText size={18} color={colors.textSecondary} strokeWidth={1.75} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyMedium" numberOfLines={1}>
            {doc.title}
          </Text>
          <Text variant="small" tone="muted">
            {doc.pageCount} pages{doc.courseName ? ` · ${doc.courseName}` : ''} · {textNote}
          </Text>
        </View>
        {pages.length ? (
          <Text variant="label" tone="accent" tabular>
            {pages.length} selected
          </Text>
        ) : null}
      </PressableScale>
      {expanded ? <PageSelector pageCount={doc.pageCount} pages={pages} onChange={onChange} current={doc.lastPage} /> : null}
    </View>
  );
}

/** Range field plus a grid of page numbers to toggle. */
function PageSelector({
  pageCount,
  pages,
  onChange,
  current,
}: {
  pageCount: number;
  pages: number[];
  onChange: (pages: number[]) => void;
  current?: number;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(formatPageRanges(pages));
  const [error, setError] = useState<string | null>(null);
  const set = new Set(pages);
  const apply = (next: number[]) => {
    onChange(next);
    setDraft(formatPageRanges(next));
    setError(null);
  };
  return (
    <View style={{ gap: space[3], paddingTop: space[3] }}>
      <View style={styles.rangeRow}>
        <View style={{ flex: 1 }}>
          <TextField
            label="Pages"
            value={draft}
            onChangeText={(t) => {
              setDraft(t);
              const parsed = parsePageRanges(t, pageCount);
              if (parsed) {
                setError(null);
                onChange(parsed);
              } else setError(`Use numbers and ranges between 1 and ${pageCount}, like 1-3, 7`);
            }}
            placeholder="e.g. 4-9, 12"
            keyboardType="numbers-and-punctuation"
            error={error}
          />
        </View>
        {/* Offset by the field label so the buttons line up with the input. */}
        <View style={styles.rangeButtons}>
          {current != null && current < pageCount ? (
            <Button label={`Page ${current + 1}`} size="sm" onPress={() => apply([current])} />
          ) : null}
          <Button label="All" size="sm" onPress={() => apply(Array.from({ length: pageCount }, (_, i) => i))} />
          <Button label="None" size="sm" variant="ghost" onPress={() => apply([])} />
        </View>
      </View>
      {pageCount <= 400 ? (
        <View style={styles.pageGrid}>
          {Array.from({ length: pageCount }, (_, i) => {
            const on = set.has(i);
            return (
              <PressableScale
                key={i}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`Page ${i + 1}`}
                onPress={() => apply(on ? pages.filter((p) => p !== i) : [...pages, i])}
                style={[
                  styles.pageChip,
                  { backgroundColor: on ? colors.accentSoft : colors.surface, borderColor: on ? colors.accent : colors.hairline },
                ]}
              >
                <Text variant="label" tone={on ? 'accent' : 'secondary'} tabular>
                  {i + 1}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

// ---- Notebooks ---------------------------------------------------------------

function NotebooksTab({
  courseId,
  items,
  upsert,
}: {
  courseId: ID | null;
  items: MaterialItem[];
  upsert: (next: MaterialItem | null, match: (it: MaterialItem) => boolean) => void;
}) {
  const { data } = useQuery(() => notebooksRepo.list(db()), ['notebooks']);
  const notebooks = useMemo(() => sortForCourse(data ?? [], courseId), [data, courseId]);
  const [openId, setOpenId] = useState<ID | null>(null);
  if (data && !notebooks.length) return <Empty icon={NotebookPen} text="No notebooks yet." />;
  return (
    <ScrollView contentContainerStyle={styles.list}>
      <Text variant="small" tone="muted">
        Notebook pages are sent as images, so handwriting and diagrams can be read.
      </Text>
      {notebooks.map((nb) => {
        const selected = items.find((it): it is Extract<MaterialItem, { kind: 'notebook' }> => it.kind === 'notebook' && it.notebookId === nb.id);
        return (
          <NotebookRow
            key={nb.id}
            notebook={nb}
            selectedNumbers={selected?.pageNumbers ?? []}
            expanded={openId === nb.id}
            onToggle={() => setOpenId(openId === nb.id ? null : nb.id)}
            onChange={(pageIds, pageNumbers) =>
              upsert(
                pageIds.length ? { kind: 'notebook', notebookId: nb.id, title: nb.title, pageIds, pageNumbers } : null,
                (it) => it.kind === 'notebook' && it.notebookId === nb.id,
              )
            }
          />
        );
      })}
    </ScrollView>
  );
}

function NotebookRow({
  notebook,
  selectedNumbers,
  expanded,
  onToggle,
  onChange,
}: {
  notebook: NotebookSummary;
  selectedNumbers: number[];
  expanded: boolean;
  onToggle: () => void;
  onChange: (pageIds: ID[], pageNumbers: number[]) => void;
}) {
  const { colors } = useTheme();
  const { data: pages } = useQuery(() => (expanded ? notebooksRepo.listPages(db(), notebook.id) : Promise.resolve(null)), ['notebooks'], [notebook.id, expanded]);
  return (
    <View style={[styles.row, { borderColor: selectedNumbers.length ? colors.accent : colors.hairline, backgroundColor: colors.raised }]}>
      <PressableScale accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggle} style={styles.rowHead}>
        <BookOpen size={18} color={colors.textSecondary} strokeWidth={1.75} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyMedium" numberOfLines={1}>
            {notebook.title}
          </Text>
          <Text variant="small" tone="muted">
            {notebook.pageCount} {notebook.pageCount === 1 ? 'page' : 'pages'}
            {notebook.courseName ? ` · ${notebook.courseName}` : ''}
          </Text>
        </View>
        {selectedNumbers.length ? (
          <Text variant="label" tone="accent" tabular>
            {selectedNumbers.length} selected
          </Text>
        ) : null}
      </PressableScale>
      {expanded && pages ? (
        <PageSelector
          pageCount={pages.length}
          pages={selectedNumbers.map((n) => n - 1)}
          onChange={(indexes) => {
            const valid = indexes.filter((i) => i < pages.length).slice(0, MAX_IMAGES);
            onChange(
              valid.map((i) => pages[i]!.id),
              valid.map((i) => i + 1),
            );
          }}
        />
      ) : null}
    </View>
  );
}

// ---- Photos ------------------------------------------------------------------

function PhotosTab({ items, setItems }: { items: MaterialItem[]; setItems: (fn: (prev: MaterialItem[]) => MaterialItem[]) => void }) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const photos = items.filter((it): it is Extract<MaterialItem, { kind: 'image' }> => it.kind === 'image');

  const add = async (source: 'camera' | 'library') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) throw new Error('Camera access was not allowed. You can allow it in Android settings.');
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsMultipleSelection: true, selectionLimit: 8 });
      if (result.canceled) return;
      setBusy(true);
      const added: MaterialItem[] = [];
      for (const [i, asset] of result.assets.entries()) {
        const label = asset.fileName ?? (source === 'camera' ? 'Photo' : `Image ${photos.length + i + 1}`);
        added.push({ kind: 'image', label, dataUrl: await photoToDataUrl(asset.uri) });
      }
      setItems((prev) => [...prev, ...added]);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.list}>
      <Text variant="small" tone="muted">
        Photos of a whiteboard, worksheet or your own working. They are scaled down before sending.
      </Text>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        {Platform.OS !== 'web' ? <Button label="Take photo" icon={Camera} onPress={() => add('camera')} loading={busy} /> : null}
        <Button label="Choose images" icon={ImageIcon} onPress={() => add('library')} loading={busy} />
      </View>
      {photos.map((p) => (
        <View key={p.dataUrl.slice(-48)} style={[styles.row, styles.rowHead, { borderColor: colors.hairline, backgroundColor: colors.raised }]}>
          <ImageIcon size={18} color={colors.textSecondary} strokeWidth={1.75} />
          <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
            {p.label}
          </Text>
          <IconButton icon={X} label={`Remove ${p.label}`} size={36} onPress={() => setItems((prev) => prev.filter((it) => it !== p))} />
        </View>
      ))}
    </ScrollView>
  );
}

function Empty({ icon: Icon, text }: { icon: typeof FileText; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <Icon size={22} color={colors.textMuted} strokeWidth={1.75} />
      <Text variant="small" tone="secondary" align="center">
        {text}
      </Text>
    </View>
  );
}

/**
 * The explicit notice shown before anything is sent: lists exactly which
 * documents, pages and images go to the AI server and on to OpenAI.
 */
export function MaterialNotice({ items, extra }: { items: MaterialItem[]; extra?: string }) {
  const { colors } = useTheme();
  const serverUrl = useAiConnection((s) => s.serverUrl);
  const lines = summarize(items);
  return (
    <View style={[styles.notice, { backgroundColor: colors.raised, borderColor: colors.hairline }]} accessibilityRole="summary">
      <ShieldCheck size={16} color={colors.textSecondary} strokeWidth={1.75} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: space[1] }}>
        <Text variant="small">
          {lines.length || extra
            ? `This will be sent to your AI server${serverUrl ? ` (${serverUrl.replace(/^https?:\/\//, '')})` : ''} and on to OpenAI:`
            : 'Only your message is sent. No notes or documents are attached.'}
        </Text>
        {lines.map((l) => (
          <Text key={l} variant="small" tone="secondary">
            {l}
          </Text>
        ))}
        {extra ? (
          <Text variant="small" tone="secondary">
            {extra}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 32,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  panel: { maxWidth: '100%', height: '86%', borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: space[6], paddingRight: space[3], paddingTop: space[3] },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[6],
    paddingVertical: space[3],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  list: { padding: space[6], gap: space[3] },
  row: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space[3] },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 44 },
  rangeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  rangeButtons: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: 28, minHeight: 44 },
  pageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  pageChip: {
    minWidth: 40,
    height: 36,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[2],
  },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[2], padding: space[8] },
  notice: {
    flexDirection: 'row',
    gap: space[3],
    padding: space[3],
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
