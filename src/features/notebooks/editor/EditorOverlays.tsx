import { Check, ExternalLink, FileText, Globe, NotebookPen, Trash2, type LucideIcon } from 'lucide-react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { Button, IconButton, PressableScale, SegmentedControl, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { documentsRepo } from '@/database/repositories/documents';
import { normalizeUrl, type LinkTarget, type ResolvedLink } from '@/database/repositories/noteLinks';
import { notebooksRepo } from '@/database/repositories/notebooks';
import { useQuery } from '@/hooks/useQuery';
import { readableError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

/**
 * Menus and dialogs owned by one notebook editor. They live in the editor's
 * own state (not a global store), so two editors side by side in split view
 * never open each other's dialogs.
 */
export type Anchor = { x: number; y: number; width: number; height: number };

export type MenuEntry = { key: string; label: string; icon: LucideIcon; onPress: () => void; destructive?: boolean; disabled?: boolean };

export type EditorOverlay =
  | { type: 'menu'; anchor: Anchor; entries: MenuEntry[] }
  | { type: 'prompt'; title: string; label: string; initial: string; placeholder?: string; confirmLabel: string; allowEmpty?: boolean; onSubmit: (v: string) => Promise<void> }
  | { type: 'link'; notebookId: ID; title: string; onSubmit: (target: LinkTarget, label: string) => Promise<void> }
  | {
      type: 'links';
      outgoing: ResolvedLink[];
      backlinks: ResolvedLink[];
      onOpen: (link: ResolvedLink, fromBacklink: boolean) => void;
      onRemove: (link: ResolvedLink) => Promise<void>;
      onAddPageLink: () => void;
    };

export function EditorOverlayHost({ overlay, onClose }: { overlay: EditorOverlay | null; onClose: () => void }) {
  if (!overlay) return null;
  switch (overlay.type) {
    case 'menu':
      return <Menu anchor={overlay.anchor} entries={overlay.entries} onClose={onClose} />;
    case 'prompt':
      return <PromptDialog request={overlay} onClose={onClose} />;
    case 'link':
      return <LinkDialog request={overlay} onClose={onClose} />;
    case 'links':
      return <LinksDialog request={overlay} onClose={onClose} />;
  }
}

// ---------------------------------------------------------------------------

const MENU_WIDTH = 232;
const MENU_ROW = 44;

function Menu({ anchor, entries, onClose }: { anchor: Anchor; entries: MenuEntry[]; onClose: () => void }) {
  const { colors } = useTheme();
  const win = useWindowDimensions();
  const height = entries.length * MENU_ROW + space[2];
  const left = Math.min(Math.max(space[2], anchor.x + anchor.width - MENU_WIDTH), win.width - MENU_WIDTH - space[2]);
  const below = anchor.y + anchor.height + 4;
  const top = below + height <= win.height - space[2] ? below : Math.max(space[2], anchor.y - height - 4);
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
      <View accessibilityRole="menu" style={[styles.menu, { left, top, backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}>
        {entries.map((e) => (
          <PressableScale
            key={e.key}
            static
            accessibilityRole="menuitem"
            accessibilityLabel={e.label}
            accessibilityState={{ disabled: !!e.disabled }}
            disabled={e.disabled}
            onPress={() => {
              onClose();
              e.onPress();
            }}
            style={({ pressed }) => [styles.menuRow, { backgroundColor: pressed ? colors.raised : 'transparent', opacity: e.disabled ? 0.45 : 1 }]}
          >
            <e.icon size={iconSize.sm} color={e.destructive ? colors.danger : colors.textSecondary} strokeWidth={iconStroke} />
            <Text variant="label" tone={e.destructive ? 'danger' : 'primary'} numberOfLines={1} style={{ flex: 1 }}>
              {e.label}
            </Text>
          </PressableScale>
        ))}
      </View>
    </Modal>
  );
}

function Dialog({ title, children, actions, onClose, width = 480 }: { title: string; children: ReactNode; actions?: ReactNode; onClose: () => void; width?: number }) {
  const { colors } = useTheme();
  const win = useWindowDimensions();
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={[styles.scrim, { backgroundColor: colors.scrim }]}>
        <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close dialog" />
        <View
          accessibilityViewIsModal
          style={[styles.dialog, { maxWidth: width, maxHeight: win.height * 0.85, backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}
        >
          <Text variant="title" accessibilityRole="header">
            {title}
          </Text>
          {children}
          {actions ? <View style={styles.actions}>{actions}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

function PromptDialog({ request, onClose }: { request: Extract<EditorOverlay, { type: 'prompt' }>; onClose: () => void }) {
  const [value, setValue] = useState(request.initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ok = request.allowEmpty || !!value.trim();
  const submit = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try {
      await request.onSubmit(value);
      onClose();
    } catch (e) {
      setError(readableError(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={request.title}
      onClose={onClose}
      actions={
        <>
          <Button label="Cancel" variant="ghost" onPress={onClose} />
          <Button label={request.confirmLabel} variant="primary" loading={busy} disabled={!ok} onPress={submit} />
        </>
      }
    >
      <TextField
        label={request.label}
        value={value}
        onChangeText={(v) => {
          setValue(v);
          setError(null);
        }}
        placeholder={request.placeholder}
        error={error}
        autoFocus
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={submit}
      />
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

type LinkKind = 'note' | 'document' | 'web';

/** Chooses what a selection or page links to: a notebook or one of its pages, a document (at a page), or a web address. */
function LinkDialog({ request, onClose }: { request: Extract<EditorOverlay, { type: 'link' }>; onClose: () => void }) {
  const { colors } = useTheme();
  const [kind, setKind] = useState<LinkKind>('note');
  const [filter, setFilter] = useState('');
  const [notebookId, setNotebookId] = useState<ID | null>(null);
  const [page, setPage] = useState<number | null>(null);
  const [documentId, setDocumentId] = useState<ID | null>(null);
  const [docPage, setDocPage] = useState('');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const notebooks = useQuery(() => notebooksRepo.list(db()), ['notebooks']);
  const documents = useQuery(() => documentsRepo.list(db()), ['documents']);
  const pages = useQuery(() => (notebookId ? notebooksRepo.listPages(db(), notebookId) : Promise.resolve([])), ['notebooks'], [notebookId]);

  const q = filter.trim().toLowerCase();
  const noteList = useMemo(() => (notebooks.data ?? []).filter((n) => !q || n.title.toLowerCase().includes(q)).slice(0, 60), [notebooks.data, q]);
  const docList = useMemo(() => (documents.data ?? []).filter((d) => !q || d.title.toLowerCase().includes(q)).slice(0, 60), [documents.data, q]);

  const target: LinkTarget | null =
    kind === 'web'
      ? normalizeUrl(url)
        ? { kind: 'url', url }
        : null
      : kind === 'note'
        ? notebookId
          ? page != null && pages.data?.[page]
            ? { kind: 'page', id: pages.data[page]!.id }
            : { kind: 'notebook', id: notebookId }
          : null
        : documentId
          ? { kind: 'document', id: documentId, pageIndex: /^\d+$/.test(docPage.trim()) ? Math.max(0, Number(docPage) - 1) : null }
          : null;

  const submit = async () => {
    if (!target || busy) return;
    setBusy(true);
    try {
      await request.onSubmit(target, label);
      onClose();
    } catch (e) {
      setError(readableError(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={request.title}
      onClose={onClose}
      width={560}
      actions={
        <>
          <Button label="Cancel" variant="ghost" onPress={onClose} />
          <Button label="Add link" variant="primary" loading={busy} disabled={!target} onPress={submit} />
        </>
      }
    >
      <SegmentedControl<LinkKind>
        accessibilityLabel="Link to"
        value={kind}
        onChange={(k) => {
          setKind(k);
          setError(null);
        }}
        options={[
          { value: 'note', label: 'Note' },
          { value: 'document', label: 'Document' },
          { value: 'web', label: 'Web page' },
        ]}
      />
      {kind === 'web' ? (
        <TextField
          label="Address"
          value={url}
          onChangeText={(v) => {
            setUrl(v);
            setError(null);
          }}
          placeholder="https://example.com/notes"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          error={url.trim() && !normalizeUrl(url) ? 'Enter a web or email address (https://… or mailto:…)' : error}
          autoFocus
        />
      ) : (
        <>
          <TextField label="Find" value={filter} onChangeText={setFilter} placeholder={kind === 'note' ? 'Notebook title' : 'Document title'} />
          <ScrollView style={{ maxHeight: 240 }} keyboardShouldPersistTaps="handled">
            {(kind === 'note' ? noteList : docList).map((item) => {
              const selected = kind === 'note' ? notebookId === item.id : documentId === item.id;
              return (
                <PressableScale
                  key={item.id}
                  static
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={item.title}
                  onPress={() => {
                    if (kind === 'note') {
                      setNotebookId(item.id);
                      setPage(null);
                    } else setDocumentId(item.id);
                    setError(null);
                  }}
                  style={({ pressed }) => [styles.pickRow, { backgroundColor: selected ? colors.accentSoft : pressed ? colors.raised : 'transparent' }]}
                >
                  {kind === 'note' ? (
                    <NotebookPen size={iconSize.sm} color={colors.textSecondary} strokeWidth={iconStroke} />
                  ) : (
                    <FileText size={iconSize.sm} color={colors.textSecondary} strokeWidth={iconStroke} />
                  )}
                  <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
                    {item.title}
                    {item.id === request.notebookId ? ' (this notebook)' : ''}
                  </Text>
                  {selected ? <Check size={iconSize.sm} color={colors.accent} strokeWidth={iconStroke} /> : null}
                </PressableScale>
              );
            })}
            {(kind === 'note' ? noteList : docList).length === 0 ? (
              <Text variant="small" tone="muted" style={{ padding: space[2] }}>
                {q ? 'Nothing matches' : kind === 'note' ? 'No notebooks yet' : 'No documents yet'}
              </Text>
            ) : null}
          </ScrollView>
          {kind === 'note' && notebookId && pages.data && pages.data.length > 1 ? (
            <View style={{ gap: space[2] }}>
              <Text variant="label" tone="secondary">
                Page
              </Text>
              <View style={styles.chips}>
                <Chip label="Whole notebook" selected={page == null} onPress={() => setPage(null)} />
                {pages.data.slice(0, 60).map((p, i) => (
                  <Chip key={p.id} label={String(i + 1)} selected={page === i} onPress={() => setPage(i)} />
                ))}
              </View>
            </View>
          ) : null}
          {kind === 'document' && documentId ? (
            <TextField label="Open at page (optional)" value={docPage} onChangeText={setDocPage} keyboardType="number-pad" placeholder="1" />
          ) : null}
        </>
      )}
      <TextField label="Label (optional)" value={label} onChangeText={setLabel} placeholder="Shown instead of the title" />
      {error ? (
        <Text variant="small" tone="danger">
          {error}
        </Text>
      ) : null}
    </Dialog>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label === 'Whole notebook' ? label : `Page ${label}`}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: selected ? colors.accentSoft : 'transparent', borderColor: selected ? colors.accent : colors.hairline }]}
    >
      <Text variant="caption" tone={selected ? 'accent' : 'secondary'}>
        {label}
      </Text>
    </PressableScale>
  );
}

// ---------------------------------------------------------------------------

function LinksDialog({ request, onClose }: { request: Extract<EditorOverlay, { type: 'links' }>; onClose: () => void }) {
  const [outgoing, setOutgoing] = useState(request.outgoing);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      title="Links"
      onClose={onClose}
      width={560}
      actions={
        <>
          <Button
            label="Link this page…"
            variant="ghost"
            onPress={() => {
              onClose();
              request.onAddPageLink();
            }}
          />
          <Button label="Done" variant="primary" onPress={onClose} />
        </>
      }
    >
      <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: space[4] }}>
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="secondary">
            From this notebook
          </Text>
          {outgoing.length ? (
            outgoing.map((l) => (
              <LinkRow
                key={l.id}
                link={l}
                primary={l.targetTitle}
                secondary={`Page ${l.sourcePageIndex + 1}${l.missing ? ' · no longer exists' : l.trashed ? ' · in the trash' : ''}`}
                onOpen={
                  l.missing
                    ? undefined
                    : () => {
                        onClose();
                        request.onOpen(l, false);
                      }
                }
                onRemove={async () => {
                  try {
                    await request.onRemove(l);
                    setOutgoing((o) => o.filter((x) => x.id !== l.id));
                  } catch (e) {
                    setError(readableError(e));
                  }
                }}
              />
            ))
          ) : (
            <Text variant="small" tone="muted">
              None yet. Select ink with the lasso and choose Link, or link a whole page.
            </Text>
          )}
        </View>
        <View style={{ gap: space[1] }}>
          <Text variant="label" tone="secondary">
            Linked from
          </Text>
          {request.backlinks.length ? (
            request.backlinks.map((l) => (
              <LinkRow
                key={l.id}
                link={l}
                primary={`${l.sourceTitle}, page ${l.sourcePageIndex + 1}`}
                secondary={`Links to ${l.target.kind === 'page' ? `page ${(l.targetPageIndex ?? 0) + 1}` : 'this notebook'}${l.sourceTrashed ? ' · in the trash' : ''}`}
                onOpen={
                  l.sourceTrashed
                    ? undefined
                    : () => {
                        onClose();
                        request.onOpen(l, true);
                      }
                }
              />
            ))
          ) : (
            <Text variant="small" tone="muted">
              No other page links here yet.
            </Text>
          )}
        </View>
        {error ? (
          <Text variant="small" tone="danger">
            {error}
          </Text>
        ) : null}
      </ScrollView>
    </Dialog>
  );
}

function LinkRow({
  link,
  primary,
  secondary,
  onOpen,
  onRemove,
}: {
  link: ResolvedLink;
  primary: string;
  secondary: string;
  onOpen?: () => void;
  onRemove?: () => void;
}) {
  const { colors } = useTheme();
  const Icon = link.target.kind === 'url' ? Globe : link.target.kind === 'document' ? FileText : NotebookPen;
  return (
    <View style={[styles.linkRow, { borderColor: colors.hairline }]}>
      <Icon size={iconSize.sm} color={colors.textSecondary} strokeWidth={iconStroke} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="label" numberOfLines={1}>
          {primary}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {secondary}
        </Text>
      </View>
      {onOpen ? <IconButton icon={ExternalLink} label={`Open ${primary}`} size={36} onPress={onOpen} /> : null}
      {onRemove ? <IconButton icon={Trash2} label={`Remove link to ${primary}`} tone="danger" size={36} onPress={onRemove} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: space[1],
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], height: MENU_ROW, paddingHorizontal: space[3] },
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  dialog: { width: '100%', borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space[6], gap: space[4] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[2], flexWrap: 'wrap' },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 44, paddingHorizontal: space[2], borderRadius: radius.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  chip: { minWidth: 36, paddingHorizontal: space[2], paddingVertical: space[1], borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
});
