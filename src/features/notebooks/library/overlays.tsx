import { Check, ChevronRight, Folder as FolderIcon, FolderOpen, Minus, Plus, type LucideIcon } from 'lucide-react-native';
import { useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { create } from 'zustand';

import { Button, Dot, PressableScale, Text, TextField } from '@/components/ui';
import { db } from '@/database/client';
import { buildFolderTree, flattenFolderTree, foldersRepo } from '@/database/repositories/folders';
import type { LibraryItem } from '@/database/repositories/notesLibrary';
import { tagsRepo } from '@/database/repositories/tags';
import { useQuery } from '@/hooks/useQuery';
import { mutate } from '@/stores/dataStore';
import { readableError } from '@/stores/overlayStore';
import { courseColors } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconSize, iconStroke, radius, space } from '@/theme/tokens';
import type { ID } from '@/types/models';

import { createFolder, LIBRARY_TABLES, refOf } from './actions';

// ---------------------------------------------------------------------------
// State: one overlay at a time, opened from anywhere in the library.

export type Anchor = { x: number; y: number; width: number; height: number };

export type MenuEntry =
  | { key: string; label: string; icon: LucideIcon; onPress: () => void; destructive?: boolean; disabled?: boolean; checked?: boolean }
  | { key: string; separator: true };

type PromptRequest = {
  title: string;
  label: string;
  initial?: string;
  placeholder?: string;
  confirmLabel: string;
  /** Show folder colour swatches. */
  withColor?: boolean;
  initialColor?: string | null;
  onSubmit: (value: string, color: string | null) => Promise<void>;
};

type FolderPickRequest = {
  title: string;
  /** Folders that cannot be chosen (a folder and its subfolders when moving it). */
  exclude?: readonly ID[];
  rootLabel: string;
  onPick: (folderId: ID | null, name: string | null) => void;
};

type Overlay =
  | { type: 'menu'; anchor: Anchor; entries: MenuEntry[] }
  | { type: 'prompt'; request: PromptRequest }
  | { type: 'folders'; request: FolderPickRequest }
  | { type: 'tags'; items: LibraryItem[] };

export const useLibraryOverlay = create<{ overlay: Overlay | null; open: (o: Overlay) => void; close: () => void }>((set) => ({
  overlay: null,
  open: (overlay) => set({ overlay }),
  close: () => set({ overlay: null }),
}));

export const openMenu = (anchor: Anchor, entries: MenuEntry[]) => useLibraryOverlay.getState().open({ type: 'menu', anchor, entries });
export const openPrompt = (request: PromptRequest) => useLibraryOverlay.getState().open({ type: 'prompt', request });
export const pickFolder = (request: FolderPickRequest) => useLibraryOverlay.getState().open({ type: 'folders', request });
export const editTags = (items: LibraryItem[]) => useLibraryOverlay.getState().open({ type: 'tags', items });
const closeOverlay = () => useLibraryOverlay.getState().close();

/** Anchor at the touch point, for menus opened by a long press or a tap on a row. */
export const anchorAt = (e: GestureResponderEvent): Anchor => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, width: 0, height: 0 });

/** Renders whichever library overlay is open. Mount once in the library screen. */
export function LibraryOverlayHost() {
  const overlay = useLibraryOverlay((s) => s.overlay);
  if (!overlay) return null;
  switch (overlay.type) {
    case 'menu':
      return <MenuPopover anchor={overlay.anchor} entries={overlay.entries} />;
    case 'prompt':
      return <PromptDialog request={overlay.request} />;
    case 'folders':
      return <FolderPicker request={overlay.request} />;
    case 'tags':
      return <TagsDialog items={overlay.items} />;
  }
}

// ---------------------------------------------------------------------------
// Overflow menu

/** Icon button that opens a menu anchored to itself. */
export function MenuButton({
  icon: Icon,
  label,
  entries,
  size = 36,
}: {
  icon: LucideIcon;
  label: string;
  entries: () => MenuEntry[];
  size?: number;
}) {
  const { colors } = useTheme();
  const ref = useRef<ComponentRef<typeof PressableScale>>(null);
  const pad = Math.max(0, (44 - size) / 2);
  return (
    <PressableScale
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={pad}
      onPress={() =>
        ref.current?.measureInWindow((x, y, width, height) => openMenu({ x, y, width, height }, entries()))
      }
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
        pressed && { backgroundColor: colors.raised },
      ]}
    >
      <Icon size={iconSize.md} color={colors.textSecondary} strokeWidth={iconStroke} />
    </PressableScale>
  );
}

const MENU_WIDTH = 232;
const MENU_ROW = 44;

function MenuPopover({ anchor, entries }: { anchor: Anchor; entries: MenuEntry[] }) {
  const { colors } = useTheme();
  const win = useWindowDimensions();
  const rows = entries.filter((e) => !('separator' in e)).length;
  const seps = entries.length - rows;
  const height = rows * MENU_ROW + seps * 9 + space[2];
  const left = Math.min(Math.max(space[2], anchor.x + anchor.width - MENU_WIDTH), win.width - MENU_WIDTH - space[2]);
  const below = anchor.y + anchor.height + 4;
  const top = below + height <= win.height - space[2] ? below : Math.max(space[2], anchor.y - height - 4);
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={closeOverlay}>
      <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={closeOverlay} accessibilityLabel="Close menu" />
      <View
        accessibilityRole="menu"
        style={[styles.menu, { left, top, backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}
      >
        {entries.map((e) =>
          'separator' in e ? (
            <View key={e.key} style={[styles.menuSep, { backgroundColor: colors.hairline }]} />
          ) : (
            <PressableScale
              key={e.key}
              static
              accessibilityRole="menuitem"
              accessibilityLabel={e.label}
              accessibilityState={{ disabled: !!e.disabled, checked: e.checked }}
              disabled={e.disabled}
              onPress={() => {
                closeOverlay();
                e.onPress();
              }}
              style={({ pressed }) => [styles.menuRow, { backgroundColor: pressed ? colors.raised : 'transparent', opacity: e.disabled ? 0.45 : 1 }]}
            >
              <e.icon size={iconSize.sm} color={e.destructive ? colors.danger : colors.textSecondary} strokeWidth={iconStroke} />
              <Text variant="label" tone={e.destructive ? 'danger' : 'primary'} numberOfLines={1} style={{ flex: 1 }}>
                {e.label}
              </Text>
              {e.checked ? <Check size={iconSize.sm} color={colors.accent} strokeWidth={iconStroke} /> : null}
            </PressableScale>
          ),
        )}
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Dialog shell

function Dialog({ title, children, actions, width = 440 }: { title: string; children: ReactNode; actions?: ReactNode; width?: number }) {
  const { colors } = useTheme();
  const win = useWindowDimensions();
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={closeOverlay}>
      <View style={[styles.scrim, { backgroundColor: colors.scrim }]}>
        <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={closeOverlay} accessibilityLabel="Close dialog" />
        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            { maxWidth: width, maxHeight: win.height * 0.8, backgroundColor: colors.surface, borderColor: colors.hairlineStrong },
          ]}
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

export const FOLDER_COLORS = courseColors.map((c) => ({ value: c.value, label: c.label }));

function ColorSwatches({ value, onChange }: { value: string | null; onChange: (c: string | null) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Colour">
      <PressableScale
        accessibilityRole="radio"
        accessibilityLabel="No colour"
        accessibilityState={{ selected: value == null }}
        onPress={() => onChange(null)}
        style={[styles.swatch, { borderColor: value == null ? colors.text : colors.hairlineStrong }]}
      >
        <Minus size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
      </PressableScale>
      {FOLDER_COLORS.map((c) => (
        <PressableScale
          key={c.value}
          accessibilityRole="radio"
          accessibilityLabel={c.label}
          accessibilityState={{ selected: value === c.value }}
          onPress={() => onChange(c.value)}
          style={[styles.swatch, { borderColor: value === c.value ? colors.text : 'transparent' }]}
        >
          <Dot color={c.value} size={22} />
        </PressableScale>
      ))}
    </View>
  );
}

function PromptDialog({ request }: { request: PromptRequest }) {
  const [value, setValue] = useState(request.initial ?? '');
  const [color, setColor] = useState<string | null>(request.initialColor ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!value.trim() || busy) return;
    setBusy(true);
    try {
      await request.onSubmit(value, color);
      closeOverlay();
    } catch (e) {
      setError(readableError(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={request.title}
      actions={
        <>
          <Button label="Cancel" variant="ghost" onPress={closeOverlay} />
          <Button label={request.confirmLabel} variant="primary" loading={busy} disabled={!value.trim()} onPress={submit} />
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
      {request.withColor ? <ColorSwatches value={color} onChange={setColor} /> : null}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Folder picker

function FolderPicker({ request }: { request: FolderPickRequest }) {
  const { colors } = useTheme();
  const folders = useQuery(() => foldersRepo.list(db()), LIBRARY_TABLES);
  const rows = useMemo(() => flattenFolderTree(buildFolderTree(folders.data ?? [])), [folders.data]);
  const exclude = useMemo(() => new Set(request.exclude ?? []), [request.exclude]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const pick = (id: ID | null, label: string | null) => {
    closeOverlay();
    request.onPick(id, label);
  };
  const create = async () => {
    try {
      const id = await createFolder(name, null, null);
      pick(id, name.trim());
    } catch (e) {
      setError(readableError(e));
    }
  };

  return (
    <Dialog title={request.title} actions={<Button label="Cancel" variant="ghost" onPress={closeOverlay} />}>
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 2 }}>
        <PickerRow icon={FolderOpen} label={request.rootLabel} depth={0} onPress={() => pick(null, null)} />
        {folders.error ? (
          <Text variant="small" tone="danger">
            {readableError(folders.error, 'Could not load folders')}
          </Text>
        ) : null}
        {rows.map((f) => (
          <PickerRow
            key={f.id}
            icon={FolderIcon}
            color={f.color}
            label={f.name}
            count={f.totalCount}
            depth={f.depth + 1}
            disabled={exclude.has(f.id)}
            onPress={() => pick(f.id, f.name)}
          />
        ))}
      </ScrollView>
      <View style={[styles.newRow, { borderTopColor: colors.hairline }]}>
        <TextInput
          value={name}
          onChangeText={(v) => {
            setName(v);
            setError(null);
          }}
          placeholder="New folder"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="New folder name"
          returnKeyType="done"
          onSubmitEditing={() => name.trim() && create()}
          style={[styles.inlineInput, { color: colors.text, backgroundColor: colors.raised, borderColor: error ? colors.danger : colors.hairline }]}
        />
        <Button label="Create" icon={Plus} size="sm" disabled={!name.trim()} onPress={create} />
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </Dialog>
  );
}

function PickerRow({
  icon: Icon,
  label,
  color,
  count,
  depth,
  disabled,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  color?: string | null;
  count?: number;
  depth: number;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      static
      accessibilityRole="button"
      accessibilityLabel={disabled ? `${label}, not available` : label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pickerRow,
        { paddingLeft: space[2] + depth * space[4], backgroundColor: pressed ? colors.raised : 'transparent', opacity: disabled ? 0.4 : 1 },
      ]}
    >
      <Icon size={iconSize.sm} color={color ?? colors.textSecondary} strokeWidth={iconStroke} />
      <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
        {label}
      </Text>
      {count != null ? (
        <Text variant="mono" tone="muted" tabular>
          {count}
        </Text>
      ) : null}
      <ChevronRight size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
    </PressableScale>
  );
}

// ---------------------------------------------------------------------------
// Tags

function TagsDialog({ items }: { items: LibraryItem[] }) {
  const { colors } = useTheme();
  const tags = useQuery(() => tagsRepo.list(db()), LIBRARY_TABLES);
  // How many of the chosen items carry each tag; updated as the user toggles.
  const [assigned, setAssigned] = useState(() => {
    const m = new Map<string, number>();
    for (const i of items) for (const t of i.tagIds) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const refs = items.map(refOf);

  const toggle = async (tagId: string) => {
    const all = (assigned.get(tagId) ?? 0) === items.length;
    try {
      await mutate(LIBRARY_TABLES, () => (all ? tagsRepo.removeFromItems(db(), tagId, refs) : tagsRepo.addToItems(db(), tagId, refs)));
      setAssigned((m) => new Map(m).set(tagId, all ? 0 : items.length));
    } catch (e) {
      setError(readableError(e));
    }
  };
  const add = async () => {
    try {
      const id = await mutate(LIBRARY_TABLES, async () => {
        const tagId = await tagsRepo.ensure(db(), name);
        await tagsRepo.addToItems(db(), tagId, refs);
        return tagId;
      });
      setAssigned((m) => new Map(m).set(id, items.length));
      setName('');
    } catch (e) {
      setError(readableError(e));
    }
  };

  return (
    <Dialog
      title={items.length === 1 ? `Tags for ${items[0]!.title}` : `Tags for ${items.length} items`}
      actions={<Button label="Done" variant="primary" onPress={closeOverlay} />}
    >
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 2 }}>
        {tags.data?.length ? (
          tags.data.map((t) => {
            const n = assigned.get(t.id) ?? 0;
            const state = n === 0 ? 'none' : n === items.length ? 'all' : 'some';
            return (
              <PressableScale
                key={t.id}
                static
                accessibilityRole="checkbox"
                accessibilityLabel={t.name}
                accessibilityState={{ checked: state === 'all' ? true : state === 'some' ? 'mixed' : false }}
                onPress={() => toggle(t.id)}
                style={({ pressed }) => [styles.pickerRow, { backgroundColor: pressed ? colors.raised : 'transparent' }]}
              >
                <View
                  style={[
                    styles.check,
                    { borderColor: state === 'none' ? colors.hairlineStrong : colors.primary, backgroundColor: state === 'none' ? 'transparent' : colors.primary },
                  ]}
                >
                  {state === 'all' ? <Check size={14} color={colors.onPrimary} strokeWidth={2.5} /> : null}
                  {state === 'some' ? <Minus size={14} color={colors.onPrimary} strokeWidth={2.5} /> : null}
                </View>
                <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
                  {t.name}
                </Text>
                <Text variant="mono" tone="muted" tabular>
                  {t.itemCount}
                </Text>
              </PressableScale>
            );
          })
        ) : tags.loading ? null : (
          <Text variant="small" tone="secondary">
            No tags yet. Tags cut across folders: give notes from different courses the same tag, such as midterm or formulas.
          </Text>
        )}
      </ScrollView>
      <View style={[styles.newRow, { borderTopColor: colors.hairline }]}>
        <TextInput
          value={name}
          onChangeText={(v) => {
            setName(v);
            setError(null);
          }}
          placeholder="New tag"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="New tag name"
          returnKeyType="done"
          onSubmitEditing={() => name.trim() && add()}
          style={[styles.inlineInput, { color: colors.text, backgroundColor: colors.raised, borderColor: error ? colors.danger : colors.hairline }]}
        />
        <Button label="Add" icon={Plus} size="sm" disabled={!name.trim()} onPress={add} />
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </Dialog>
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
  menuSep: { height: StyleSheet.hairlineWidth, marginVertical: space[1] },
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  dialog: { width: '100%', borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, padding: space[6], gap: space[4] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space[1] },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 44, paddingHorizontal: space[2], borderRadius: radius.sm },
  newRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[3] },
  inlineInput: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space[3],
    fontFamily: fontFamily.regular,
    fontSize: 15,
  },
  check: { width: 20, height: 20, borderRadius: 4, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
