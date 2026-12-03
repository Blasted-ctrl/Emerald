import {
  ChevronDown,
  ChevronRight,
  Clock,
  Folder as FolderIcon,
  FolderPlus,
  Hash,
  Library,
  Star,
  Tag as TagIcon,
  Trash2,
  type LucideIcon,
} from 'lucide-react-native';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { IconButton, PressableScale, Text } from '@/components/ui';
import { buildFolderTree, flattenFolderTree, type Folder } from '@/database/repositories/folders';
import type { LibraryCounts, LibraryView } from '@/database/repositories/notesLibrary';
import type { Tag } from '@/database/repositories/tags';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';

import { anchorAt, openMenu, pickFolder, type MenuEntry } from './overlays';

export const RAIL_WIDTH = 236;

export function viewKey(v: LibraryView): string {
  return v.type === 'folder' ? `folder:${v.folderId}` : v.type === 'tag' ? `tag:${v.tagId}` : v.type;
}

type RailProps = {
  view: LibraryView;
  onChange: (v: LibraryView) => void;
  folders: Folder[];
  tags: Tag[];
  counts: LibraryCounts | undefined;
  collapsed: readonly string[];
  onToggleCollapsed: (id: string) => void;
  folderMenu: (f: Folder) => MenuEntry[];
  tagMenu: (t: Tag) => MenuEntry[];
  onNewFolder: () => void;
};

/** Side rail for wide layouts: views, the folder tree and tags. */
export function LibraryRail(p: RailProps) {
  const { colors } = useTheme();
  const key = viewKey(p.view);
  const collapsedSet = useMemo(() => new Set(p.collapsed), [p.collapsed]);
  const tree = useMemo(() => buildFolderTree(p.folders), [p.folders]);
  const rows = useMemo(() => flattenFolderTree(tree, collapsedSet), [tree, collapsedSet]);

  return (
    <View style={[styles.rail, { borderRightColor: colors.hairline }]}>
      <ScrollView contentContainerStyle={styles.railContent} showsVerticalScrollIndicator={false}>
        <RailRow icon={Library} label="All notes" count={p.counts?.all} active={key === 'all'} onPress={() => p.onChange({ type: 'all' })} />
        <RailRow icon={Clock} label="Recent" count={p.counts?.recent} active={key === 'recent'} onPress={() => p.onChange({ type: 'recent' })} />
        <RailRow icon={Star} label="Favourites" count={p.counts?.favorites} active={key === 'favorites'} onPress={() => p.onChange({ type: 'favorites' })} />

        <View style={styles.groupHeader}>
          <Text variant="caption" tone="muted">
            Folders
          </Text>
          <IconButton icon={FolderPlus} label="New folder" size={32} onPress={p.onNewFolder} />
        </View>
        {rows.length ? (
          rows.map((f) => (
            <RailRow
              key={f.id}
              icon={FolderIcon}
              iconColor={f.color}
              label={f.name}
              count={f.totalCount}
              depth={f.depth}
              active={key === `folder:${f.id}`}
              expandable={f.children.length > 0}
              expanded={!collapsedSet.has(f.id)}
              onToggle={() => p.onToggleCollapsed(f.id)}
              onPress={() => p.onChange({ type: 'folder', folderId: f.id })}
              onLongPress={(e) => openMenu(anchorAt(e), p.folderMenu(f))}
            />
          ))
        ) : (
          <Text variant="small" tone="muted" style={styles.hint}>
            Group notes and PDFs into folders, inside each other as deep as you like.
          </Text>
        )}

        <View style={styles.groupHeader}>
          <Text variant="caption" tone="muted">
            Tags
          </Text>
        </View>
        {p.tags.length ? (
          p.tags.map((t) => (
            <RailRow
              key={t.id}
              icon={Hash}
              label={t.name}
              count={t.itemCount}
              active={key === `tag:${t.id}`}
              onPress={() => p.onChange({ type: 'tag', tagId: t.id })}
              onLongPress={(e) => openMenu(anchorAt(e), p.tagMenu(t))}
            />
          ))
        ) : (
          <Text variant="small" tone="muted" style={styles.hint}>
            Tag notes from their menu to group them across folders.
          </Text>
        )}
      </ScrollView>
      <View style={[styles.footer, { borderTopColor: colors.hairline }]}>
        <RailRow icon={Trash2} label="Trash" count={p.counts?.trash} active={key === 'trash'} onPress={() => p.onChange({ type: 'trash' })} />
      </View>
    </View>
  );
}

function RailRow({
  icon: Icon,
  iconColor,
  label,
  count,
  active,
  depth = 0,
  expandable,
  expanded,
  onToggle,
  onPress,
  onLongPress,
}: {
  icon: LucideIcon;
  iconColor?: string | null;
  label: string;
  count?: number;
  active: boolean;
  depth?: number;
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  onPress: () => void;
  onLongPress?: (e: Parameters<typeof anchorAt>[0]) => void;
}) {
  const { colors } = useTheme();
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <View style={[styles.rowWrap, { paddingLeft: depth * space[3] }]}>
      {onToggle ? (
        expandable ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={expanded ? `Collapse ${label}` : `Expand ${label}`}
            hitSlop={6}
            onPress={onToggle}
            style={styles.chevron}
          >
            <Chevron size={14} color={colors.textMuted} strokeWidth={iconStroke} />
          </PressableScale>
        ) : (
          <View style={styles.chevron} />
        )
      ) : null}
      <PressableScale
        static
        accessibilityRole="button"
        accessibilityLabel={count != null ? `${label}, ${count}` : label}
        accessibilityState={{ selected: active }}
        accessibilityHint={onLongPress ? 'Long press for options' : undefined}
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: active ? colors.raised : pressed ? colors.pressed : 'transparent',
            borderColor: active ? colors.hairline : 'transparent',
          },
        ]}
      >
        <Icon size={iconSize.sm} color={iconColor ?? (active ? colors.accent : colors.textSecondary)} fill={iconColor && Icon === FolderIcon ? iconColor : 'none'} strokeWidth={iconStroke} />
        <Text variant="label" tone={active ? 'primary' : 'secondary'} numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </Text>
        {count != null ? (
          <Text variant="mono" tone="muted" tabular>
            {count}
          </Text>
        ) : null}
      </PressableScale>
    </View>
  );
}

/** Horizontal rail for narrow layouts. Folders and tags open pickers. */
export function LibraryChips({
  view,
  onChange,
  counts,
  tags,
  currentName,
}: {
  view: LibraryView;
  onChange: (v: LibraryView) => void;
  counts: LibraryCounts | undefined;
  tags: Tag[];
  /** Name of the open folder or tag, shown on its chip. */
  currentName: string | null;
}) {
  const chips: { key: string; label: string; icon: LucideIcon; count?: number; active: boolean; onPress: (e: Parameters<typeof anchorAt>[0]) => void }[] = [
    { key: 'all', label: 'All notes', icon: Library, count: counts?.all, active: view.type === 'all', onPress: () => onChange({ type: 'all' }) },
    { key: 'recent', label: 'Recent', icon: Clock, active: view.type === 'recent', onPress: () => onChange({ type: 'recent' }) },
    { key: 'favorites', label: 'Favourites', icon: Star, count: counts?.favorites, active: view.type === 'favorites', onPress: () => onChange({ type: 'favorites' }) },
    {
      key: 'folders',
      label: view.type === 'folder' && currentName ? currentName : 'Folders',
      icon: FolderIcon,
      active: view.type === 'folder',
      onPress: () =>
        pickFolder({
          title: 'Open folder',
          rootLabel: 'All notes',
          onPick: (id) => onChange(id ? { type: 'folder', folderId: id } : { type: 'all' }),
        }),
    },
    {
      key: 'tags',
      label: view.type === 'tag' && currentName ? currentName : 'Tags',
      icon: TagIcon,
      active: view.type === 'tag',
      onPress: (e) =>
        openMenu(
          anchorAt(e),
          tags.length
            ? tags.map((t) => ({ key: t.id, label: `${t.name}  ${t.itemCount}`, icon: Hash, checked: view.type === 'tag' && view.tagId === t.id, onPress: () => onChange({ type: 'tag', tagId: t.id }) }))
            : [{ key: 'none', label: 'No tags yet', icon: Hash, disabled: true, onPress: () => undefined }],
        ),
    },
    { key: 'trash', label: 'Trash', icon: Trash2, count: counts?.trash, active: view.type === 'trash', onPress: () => onChange({ type: 'trash' }) },
  ];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {chips.map(({ key, ...c }) => (
        <Chip key={key} {...c} />
      ))}
    </ScrollView>
  );
}

function Chip({
  label,
  icon: Icon,
  count,
  active,
  onPress,
}: {
  label: string;
  icon: LucideIcon;
  count?: number;
  active: boolean;
  onPress: (e: Parameters<typeof anchorAt>[0]) => void;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={count != null ? `${label}, ${count}` : label}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: active ? colors.accentSoft : colors.raised, borderColor: active ? colors.accent : colors.hairline }]}
    >
      <Icon size={iconSize.sm} color={active ? colors.accent : colors.textSecondary} strokeWidth={iconStroke} />
      <Text variant="label" tone={active ? 'primary' : 'secondary'} numberOfLines={1} style={{ maxWidth: 180 }}>
        {label}
      </Text>
      {count != null ? (
        <Text variant="mono" tone="muted" tabular>
          {count}
        </Text>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  rail: { width: RAIL_WIDTH, borderRightWidth: StyleSheet.hairlineWidth },
  railContent: { paddingRight: space[3], paddingBottom: space[4], gap: 2 },
  groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space[4], paddingLeft: space[3], minHeight: 32 },
  hint: { paddingHorizontal: space[3], paddingVertical: space[1] },
  rowWrap: { flexDirection: 'row', alignItems: 'center' },
  chevron: { width: 20, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 44,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[2], paddingRight: space[3] },
  chips: { gap: space[2], paddingVertical: space[1] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 40,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
