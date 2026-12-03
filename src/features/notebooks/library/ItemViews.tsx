import { Check, Ellipsis, FileText, Folder as FolderIcon, NotebookPen, Star } from 'lucide-react-native';
import { Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { CourseTab, PressableScale, Text } from '@/components/ui';
import type { Folder, TrashedFolder } from '@/database/repositories/folders';
import type { LibraryItem } from '@/database/repositories/notesLibrary';
import { useTheme } from '@/theme/ThemeProvider';
import { iconSize, iconStroke, radius, space } from '@/theme/tokens';
import { format } from '@/utils/date';

import type { LibraryDensity } from './prefsStore';
import { MenuButton, type MenuEntry } from './overlays';
import { ItemThumbnail } from './Thumbnail';

export type ItemViewProps = {
  item: LibraryItem;
  density: LibraryDensity;
  selecting: boolean;
  selected: boolean;
  inTrash: boolean;
  /** Show which folder the item is in (views that mix folders). */
  showFolder: boolean;
  onPress: (e: GestureResponderEvent) => void;
  onLongPress: () => void;
  menu: () => MenuEntry[];
};

function metaLine(item: LibraryItem, inTrash: boolean, showFolder: boolean): string {
  const pages = `${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'}`;
  const when = inTrash && item.deletedAt ? `Deleted ${format.dayMonth(item.deletedAt)}` : format.dayMonth(item.lastOpenedAt ?? item.editedAt);
  return [item.kind === 'document' ? `PDF · ${pages}` : pages, showFolder ? item.folderName : null, when].filter(Boolean).join(' · ');
}

function KindIcon({ item, color }: { item: LibraryItem; color: string }) {
  const Icon = item.kind === 'notebook' ? NotebookPen : FileText;
  return <Icon size={iconSize.sm} color={color} strokeWidth={iconStroke} accessibilityLabel={item.kind === 'notebook' ? 'Notebook' : 'PDF'} />;
}

function SelectMark({ selected }: { selected: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.mark,
        { borderColor: selected ? colors.primary : colors.hairlineStrong, backgroundColor: selected ? colors.primary : colors.surface },
      ]}
    >
      {selected ? <Check size={14} color={colors.onPrimary} strokeWidth={2.5} /> : null}
    </View>
  );
}

const label = (item: LibraryItem) =>
  `${item.title}, ${item.kind === 'notebook' ? 'notebook' : 'PDF'}, ${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'}${item.isFavorite ? ', favourite' : ''}`;

/**
 * Tiles contain their own menu button. React Native Web renders the button
 * role as a <button>, and a button inside a button is invalid HTML, so on the
 * web the tile is a focusable element without that role.
 */
const TILE_ROLE = Platform.OS === 'web' ? undefined : ('button' as const);

export const GRID_THUMB_HEIGHT: Record<LibraryDensity, number> = { comfortable: 176, compact: 120 };

export function ItemCard({ item, density, selecting, selected, inTrash, showFolder, onPress, onLongPress, menu, width }: ItemViewProps & { width: number }) {
  const { colors } = useTheme();
  const compact = density === 'compact';
  const thumbHeight = GRID_THUMB_HEIGHT[density];
  return (
    <PressableScale
      static
      accessibilityRole={selecting ? 'checkbox' : TILE_ROLE}
      accessibilityLabel={label(item)}
      accessibilityState={selecting ? { checked: selected } : undefined}
      accessibilityHint={selecting ? undefined : 'Long press to select'}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: pressed ? colors.raised : colors.surface,
          borderColor: selected ? colors.primary : colors.hairline,
          borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View style={[styles.cover, { height: thumbHeight, backgroundColor: colors.raised }]}>
        <ItemThumbnail item={item} maxWidth={width - space[4]} maxHeight={thumbHeight - space[4]} />
        {selecting ? (
          <View style={styles.markCorner}>
            <SelectMark selected={selected} />
          </View>
        ) : null}
        {item.isFavorite ? (
          <View style={styles.starCorner}>
            <Star size={iconSize.sm} color={colors.warning} fill={colors.warning} strokeWidth={iconStroke} accessibilityLabel="Favourite" />
          </View>
        ) : null}
      </View>
      <View style={[styles.cardMeta, compact && styles.cardMetaCompact]}>
        {item.courseColor ? <CourseTab color={item.courseColor} height={compact ? 20 : 34} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant={compact ? 'label' : 'bodyMedium'} numberOfLines={compact ? 1 : 2}>
            {item.title}
          </Text>
          <View style={styles.metaRow}>
            <KindIcon item={item} color={colors.textMuted} />
            <Text variant="caption" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
              {metaLine(item, inTrash, showFolder)}
            </Text>
          </View>
        </View>
        {selecting ? null : <MenuButton icon={Ellipsis} label={`Options for ${item.title}`} entries={menu} size={32} />}
      </View>
    </PressableScale>
  );
}

export function ItemRow({ item, density, selecting, selected, inTrash, showFolder, onPress, onLongPress, menu }: ItemViewProps) {
  const { colors } = useTheme();
  const compact = density === 'compact';
  return (
    <PressableScale
      static
      accessibilityRole={selecting ? 'checkbox' : TILE_ROLE}
      accessibilityLabel={label(item)}
      accessibilityState={selecting ? { checked: selected } : undefined}
      accessibilityHint={selecting ? undefined : 'Long press to select'}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.row,
        { minHeight: compact ? 48 : 68, backgroundColor: selected ? colors.accentSoft : pressed ? colors.raised : 'transparent', borderBottomColor: colors.hairline },
      ]}
    >
      {selecting ? <SelectMark selected={selected} /> : null}
      {item.courseColor ? <CourseTab color={item.courseColor} height={compact ? 24 : 40} /> : <View style={{ width: 3 }} />}
      {compact ? (
        <KindIcon item={item} color={colors.textMuted} />
      ) : (
        <View style={styles.rowThumb}>
          <ItemThumbnail item={item} maxWidth={40} maxHeight={54} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant={compact ? 'label' : 'body'} numberOfLines={1}>
          {item.title}
        </Text>
        {compact ? null : (
          <View style={styles.metaRow}>
            <KindIcon item={item} color={colors.textMuted} />
            <Text variant="small" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
              {[item.courseName, metaLine(item, inTrash, showFolder)].filter(Boolean).join(' · ')}
            </Text>
          </View>
        )}
      </View>
      {compact ? (
        <Text variant="mono" tone="muted" tabular numberOfLines={1}>
          {metaLine(item, inTrash, showFolder)}
        </Text>
      ) : null}
      {item.isFavorite ? <Star size={iconSize.sm} color={colors.warning} fill={colors.warning} strokeWidth={iconStroke} accessibilityLabel="Favourite" /> : null}
      {selecting ? null : <MenuButton icon={Ellipsis} label={`Options for ${item.title}`} entries={menu} />}
    </PressableScale>
  );
}

/** Subfolder entry shown above the notes of a folder. */
export function FolderTile({
  folder,
  onPress,
  menu,
}: {
  folder: Folder;
  onPress: () => void;
  menu: () => MenuEntry[];
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      static
      accessibilityRole={TILE_ROLE}
      accessibilityLabel={`Folder ${folder.name}, ${folder.totalCount} items`}
      onPress={onPress}
      style={({ pressed }) => [styles.folderTile, { backgroundColor: pressed ? colors.raised : colors.surface, borderColor: colors.hairline }]}
    >
      <FolderIcon size={iconSize.md} color={folder.color ?? colors.textSecondary} fill={folder.color ?? 'none'} strokeWidth={iconStroke} />
      <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
        {folder.name}
      </Text>
      <Text variant="mono" tone="muted" tabular>
        {folder.totalCount}
      </Text>
      <MenuButton icon={Ellipsis} label={`Options for folder ${folder.name}`} entries={menu} size={32} />
    </PressableScale>
  );
}

export function TrashedFolderRow({ folder, menu }: { folder: TrashedFolder; menu: () => MenuEntry[] }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { minHeight: 60, borderBottomColor: colors.hairline }]}>
      <View style={{ width: 3 }} />
      <FolderIcon size={iconSize.md} color={folder.color ?? colors.textSecondary} strokeWidth={iconStroke} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" numberOfLines={1}>
          {folder.name}
        </Text>
        <Text variant="small" tone="secondary" numberOfLines={1}>
          {`Folder · ${folder.itemCount} ${folder.itemCount === 1 ? 'item' : 'items'}${folder.folderCount > 1 ? ` · ${folder.folderCount - 1} subfolder${folder.folderCount === 2 ? '' : 's'}` : ''} · Deleted ${format.dayMonth(folder.deletedAt)}`}
        </Text>
      </View>
      <MenuButton icon={Ellipsis} label={`Options for folder ${folder.name}`} entries={menu} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: 'hidden' },
  cover: { alignItems: 'center', justifyContent: 'center' },
  markCorner: { position: 'absolute', top: space[2], left: space[2] },
  starCorner: { position: 'absolute', top: space[2], right: space[2] },
  cardMeta: { flexDirection: 'row', gap: space[2], paddingLeft: space[3], paddingRight: space[1], paddingVertical: space[2], alignItems: 'flex-start' },
  cardMetaCompact: { paddingVertical: space[1], alignItems: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  mark: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowThumb: { width: 40, height: 56, alignItems: 'center', justifyContent: 'center' },
  folderTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 48,
    paddingLeft: space[3],
    paddingRight: space[1],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
