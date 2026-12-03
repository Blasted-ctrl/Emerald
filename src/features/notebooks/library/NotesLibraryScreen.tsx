import { FlashList } from '@shopify/flash-list';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowDownUp,
  ChevronRight,
  Clock,
  Copy,
  Ellipsis,
  FileText,
  FileUp,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Info,
  LayoutGrid,
  Library,
  List,
  ListChecks,
  NotebookPen,
  Pencil,
  Plus,
  RotateCcw,
  Rows3,
  Search,
  Sparkles,
  SearchX,
  Star,
  Tag as TagIcon,
  Trash2,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, EmptyState, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { foldersRepo, pathOf, subtreeOf, type Folder, type TrashedFolder } from '@/database/repositories/folders';
import { notesLibraryRepo, type LibraryItem, type LibrarySort, type LibraryView } from '@/database/repositories/notesLibrary';
import { tagsRepo, type Tag } from '@/database/repositories/tags';
import { useImportPdfs } from '@/features/documents/DocumentsScreen';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { pdfSupported } from '@/services/documents';
import { mutate } from '@/stores/dataStore';
import { readableError } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, iconSize, iconStroke, radius, space } from '@/theme/tokens';

import {
  countLabel,
  createFolder,
  deleteTag,
  duplicateNotebooks,
  emptyTrash,
  LIBRARY_TABLES,
  moveFolder,
  moveItems,
  purgeFolder,
  purgeItems,
  refOf,
  renameItem,
  restoreFolder,
  restoreItems,
  setFavorite,
  trashFolder,
  trashItems,
  updateFolder,
} from './actions';
import { FolderTile, ItemCard, ItemRow, TrashedFolderRow } from './ItemViews';
import { LibraryChips, LibraryRail, RAIL_WIDTH, viewKey } from './LibraryRail';
import { anchorAt, editTags, LibraryOverlayHost, MenuButton, openMenu, openPrompt, pickFolder, type MenuEntry } from './overlays';
import { useLibraryPrefs } from './prefsStore';
import { RecentlyClosed } from './RecentlyClosed';

const GAP = space[3];
/** Content width from which the filter rail sits beside the notes instead of above them. */
const RAIL_MIN_WIDTH = 900;

const SORT_LABELS: Record<LibrarySort, string> = {
  opened: 'Recently opened',
  edited: 'Recently edited',
  name: 'Name',
  created: 'Date created',
};

const itemKey = (i: Pick<LibraryItem, 'kind' | 'id'>) => `${i.kind}:${i.id}`;

/**
 * The notes library: notebooks and PDFs together, in nested coloured folders,
 * with recent, favourites, tags, search, grid or list views, bulk actions and
 * a trash.
 */
export function NotesLibraryScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { gutter, contentWidth, isTablet } = useLayout();
  const params = useLocalSearchParams<{ folder?: string }>();

  const loadPrefs = useLibraryPrefs((s) => s.load);
  const layoutMode = useLibraryPrefs((s) => s.layout);
  const density = useLibraryPrefs((s) => s.density);
  const sort = useLibraryPrefs((s) => s.sort);
  const collapsed = useLibraryPrefs((s) => s.collapsed);
  const setPrefs = useLibraryPrefs((s) => s.set);
  const toggleCollapsed = useLibraryPrefs((s) => s.toggleCollapsed);
  useEffect(() => {
    loadPrefs().catch(() => undefined);
  }, [loadPrefs]);

  // A link such as /notebooks?folder=<id> (from search) opens that folder.
  const [view, setView] = useState<LibraryView>(params.folder ? { type: 'folder', folderId: params.folder } : { type: 'all' });
  const [linkedFolder, setLinkedFolder] = useState(params.folder);
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  if (params.folder !== linkedFolder) {
    setLinkedFolder(params.folder);
    if (params.folder) {
      setView({ type: 'folder', folderId: params.folder });
      setSelection(null);
    }
  }
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim());

  const key = viewKey(view);
  const inTrash = view.type === 'trash';
  const items = useQuery(
    () => notesLibraryRepo.list(db(), { view, sort, search: query }),
    [...LIBRARY_TABLES, 'courses'],
    [key, sort, query],
  );
  const folders = useQuery(() => foldersRepo.list(db()), LIBRARY_TABLES);
  const tags = useQuery(() => tagsRepo.list(db()), LIBRARY_TABLES);
  const counts = useQuery(() => notesLibraryRepo.counts(db()), LIBRARY_TABLES);
  const trashedFolders = useQuery(
    () => (inTrash ? foldersRepo.listTrashed(db()) : Promise.resolve([] as TrashedFolder[])),
    LIBRARY_TABLES,
    [inTrash],
  );

  // Writing and opening notes happen in the editors without a table change
  // (ink saves are too frequent to broadcast), so refresh dates, order and
  // thumbnails whenever the library comes back into view.
  const reloadItems = items.reload;
  const reloadCounts = counts.reload;
  useFocusEffect(
    useCallback(() => {
      reloadItems();
      reloadCounts();
    }, [reloadItems, reloadCounts]),
  );

  const folderList = useMemo(() => folders.data ?? [], [folders.data]);
  const tagList = useMemo(() => tags.data ?? [], [tags.data]);
  const crumbs = useMemo(() => (view.type === 'folder' ? pathOf(folderList, view.folderId) : []), [folderList, view]);
  const currentFolder = crumbs.length ? crumbs[crumbs.length - 1]! : null;
  const folderMissing = view.type === 'folder' && !!folders.data && !currentFolder;
  const currentTag = view.type === 'tag' ? (tagList.find((t) => t.id === view.tagId) ?? null) : null;
  const subfolders = useMemo(
    () => (currentFolder ? folderList.filter((f) => f.parentId === currentFolder.id) : []),
    [currentFolder, folderList],
  );
  const visibleTrashedFolders = useMemo(() => {
    const q = query.toLowerCase();
    return (trashedFolders.data ?? []).filter((f) => !q || f.name.toLowerCase().includes(q));
  }, [trashedFolders.data, query]);
  const list = items.data ?? [];

  const { importing, run: importPdfs } = useImportPdfs(null, currentFolder?.id ?? null);

  // Layout: rail beside the notes when there is room, chips above them otherwise.
  const railBeside = contentWidth >= RAIL_MIN_WIDTH;
  const listWidth = Math.max(240, contentWidth - gutter * 2 - (railBeside ? RAIL_WIDTH + space[5] : 0));
  const minColumn = density === 'compact' ? 150 : 196;
  const columns = layoutMode === 'grid' ? Math.max(2, Math.floor((listWidth + GAP) / (minColumn + GAP))) : 1;
  const cardWidth = Math.floor(listWidth / columns - GAP);

  const changeView = (v: LibraryView) => {
    setView(v);
    setSelection(null);
  };

  const openItem = (item: LibraryItem) => router.push(item.kind === 'notebook' ? `/notebook/${item.id}` : `/document/${item.id}`);

  const toggleSelected = (item: LibraryItem) =>
    setSelection((s) => {
      const next = new Set(s ?? []);
      const k = itemKey(item);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const selectedItems = selection ? list.filter((i) => selection.has(itemKey(i))) : [];

  // ---- menus

  const newFolder = (parentId: string | null) =>
    openPrompt({
      title: parentId ? 'New subfolder' : 'New folder',
      label: 'Name',
      placeholder: 'Thermodynamics',
      confirmLabel: 'Create',
      withColor: true,
      onSubmit: async (name, color) => {
        await createFolder(name, parentId, color);
      },
    });

  const itemMenu = (item: LibraryItem): MenuEntry[] => {
    const ref = refOf(item);
    if (inTrash) {
      return [
        { key: 'restore', label: 'Restore', icon: RotateCcw, onPress: () => void restoreItems([ref]) },
        { key: 'sep', separator: true },
        { key: 'purge', label: 'Delete permanently', icon: Trash2, destructive: true, onPress: () => void purgeItems([item]) },
      ];
    }
    return [
      { key: 'open', label: 'Open', icon: item.kind === 'notebook' ? NotebookPen : FileText, onPress: () => openItem(item) },
      {
        key: 'rename',
        label: 'Rename',
        icon: Pencil,
        onPress: () =>
          openPrompt({ title: 'Rename', label: 'Title', initial: item.title, confirmLabel: 'Rename', onSubmit: (v) => renameItem(ref, v) }),
      },
      {
        key: 'move',
        label: 'Move to folder',
        icon: FolderInput,
        onPress: () => pickFolder({ title: `Move ${item.title}`, rootLabel: 'No folder', onPick: (id, name) => void moveItems([ref], id, name) }),
      },
      ...(item.kind === 'notebook'
        ? [{ key: 'duplicate', label: 'Duplicate', icon: Copy, onPress: () => void duplicateNotebooks([item.id]) }]
        : []),
      {
        key: 'favourite',
        label: item.isFavorite ? 'Remove from favourites' : 'Add to favourites',
        icon: Star,
        onPress: () => void setFavorite([ref], !item.isFavorite),
      },
      { key: 'tags', label: 'Tags', icon: TagIcon, onPress: () => editTags([item]) },
      {
        key: 'details',
        label: 'Course and details',
        icon: Info,
        onPress: () => router.push({ pathname: item.kind === 'notebook' ? '/notebook-form' : '/document-form', params: { id: item.id } }),
      },
      { key: 'sep', separator: true },
      { key: 'trash', label: 'Move to trash', icon: Trash2, destructive: true, onPress: () => void trashItems([ref]) },
    ];
  };

  const folderMenu = (f: Folder): MenuEntry[] => [
    { key: 'open', label: 'Open', icon: FolderOpen, onPress: () => changeView({ type: 'folder', folderId: f.id }) },
    { key: 'sub', label: 'New subfolder', icon: FolderPlus, onPress: () => newFolder(f.id) },
    { key: 'ask', label: 'Ask Emerald about this folder', icon: Sparkles, onPress: () => router.push({ pathname: '/ask', params: { folderId: f.id } }) },
    {
      key: 'edit',
      label: 'Rename and colour',
      icon: Pencil,
      onPress: () =>
        openPrompt({
          title: 'Edit folder',
          label: 'Name',
          initial: f.name,
          withColor: true,
          initialColor: f.color,
          confirmLabel: 'Save',
          onSubmit: (name, color) => updateFolder(f, name, color),
        }),
    },
    {
      key: 'move',
      label: 'Move',
      icon: FolderInput,
      onPress: () =>
        pickFolder({
          title: `Move ${f.name}`,
          rootLabel: 'Top level',
          exclude: subtreeOf(folderList, f.id),
          onPick: (id, name) => void moveFolder(f, id, name),
        }),
    },
    { key: 'sep', separator: true },
    {
      key: 'trash',
      label: 'Move to trash',
      icon: Trash2,
      destructive: true,
      onPress: async () => {
        const inside = crumbs.some((c) => c.id === f.id);
        if ((await trashFolder(f)) && inside) changeView(f.parentId ? { type: 'folder', folderId: f.parentId } : { type: 'all' });
      },
    },
  ];

  const tagMenu = (t: Tag): MenuEntry[] => [
    { key: 'open', label: 'Show notes', icon: TagIcon, onPress: () => changeView({ type: 'tag', tagId: t.id }) },
    {
      key: 'rename',
      label: 'Rename tag',
      icon: Pencil,
      onPress: () =>
        openPrompt({
          title: 'Rename tag',
          label: 'Name',
          initial: t.name,
          confirmLabel: 'Rename',
          onSubmit: (v) => mutate(LIBRARY_TABLES, () => tagsRepo.rename(db(), t.id, v)),
        }),
    },
    { key: 'sep', separator: true },
    {
      key: 'delete',
      label: 'Delete tag',
      icon: Trash2,
      destructive: true,
      onPress: async () => {
        if ((await deleteTag(t)) && view.type === 'tag' && view.tagId === t.id) changeView({ type: 'all' });
      },
    },
  ];

  const trashedFolderMenu = (f: TrashedFolder): MenuEntry[] => [
    { key: 'restore', label: 'Restore', icon: RotateCcw, onPress: () => void restoreFolder(f) },
    { key: 'sep', separator: true },
    { key: 'purge', label: 'Delete permanently', icon: Trash2, destructive: true, onPress: () => void purgeFolder(f) },
  ];

  const sortMenu = (): MenuEntry[] =>
    (Object.keys(SORT_LABELS) as LibrarySort[]).map((s) => ({
      key: s,
      label: SORT_LABELS[s],
      icon: s === 'name' ? ArrowDownUp : Clock,
      checked: s === sort,
      onPress: () => setPrefs({ sort: s }),
    }));

  const newMenu = (): MenuEntry[] => [
    {
      key: 'notebook',
      label: currentFolder ? `Notebook in ${currentFolder.name}` : 'Notebook',
      icon: NotebookPen,
      onPress: () => router.push({ pathname: '/notebook-form', params: currentFolder ? { folderId: currentFolder.id } : {} }),
    },
    {
      key: 'folder',
      label: currentFolder ? `Subfolder in ${currentFolder.name}` : 'Folder',
      icon: FolderPlus,
      onPress: () => newFolder(currentFolder?.id ?? null),
    },
  ];

  // ---- item interaction

  const onItemPress = (item: LibraryItem, e: GestureResponderEvent) => {
    if (selection) toggleSelected(item);
    else if (inTrash) openMenu(anchorAt(e), itemMenu(item));
    else openItem(item);
  };
  const onItemLongPress = (item: LibraryItem) => {
    if (!selection) setSelection(new Set([itemKey(item)]));
    else toggleSelected(item);
  };

  const renderItem = ({ item }: { item: LibraryItem }) => {
    const props = {
      item,
      density,
      selecting: !!selection,
      selected: !!selection?.has(itemKey(item)),
      inTrash,
      showFolder: view.type !== 'folder',
      onPress: (e: GestureResponderEvent) => onItemPress(item, e),
      onLongPress: () => onItemLongPress(item),
      menu: () => itemMenu(item),
    };
    return layoutMode === 'grid' ? (
      <View style={{ padding: GAP / 2 }}>
        <ItemCard {...props} width={cardWidth} />
      </View>
    ) : (
      <ItemRow {...props} />
    );
  };

  // ---- header

  const title =
    view.type === 'all'
      ? 'All notes'
      : view.type === 'recent'
        ? 'Recent'
        : view.type === 'favorites'
          ? 'Favourites'
          : view.type === 'trash'
            ? 'Trash'
            : view.type === 'folder'
              ? (currentFolder?.name ?? 'Folder')
              : (currentTag?.name ?? 'Tag');

  const shownCount = list.length + (inTrash ? visibleTrashedFolders.length : 0);
  const meta = items.data
    ? inTrash
      ? `${countLabel(shownCount, 'entry', 'entries')} · kept until you delete them`
      : view.type === 'recent'
        ? `${countLabel(list.length, 'note')} you opened most recently`
        : countLabel(list.length, 'note')
    : undefined;

  const selectionBar = selection ? (
    <View style={styles.toolbar}>
      <IconButton icon={X} label="Stop selecting" onPress={() => setSelection(null)} />
      <Text variant="label" style={{ minWidth: 88 }}>
        {selection.size} selected
      </Text>
      <Button
        label={selection.size === list.length && list.length > 0 ? 'Clear' : 'Select all'}
        size="sm"
        variant="ghost"
        onPress={() => setSelection(selection.size === list.length ? new Set() : new Set(list.map(itemKey)))}
      />
      <View style={{ flex: 1 }} />
      {inTrash ? (
        <>
          <Button
            label="Restore"
            icon={RotateCcw}
            size="sm"
            disabled={!selectedItems.length}
            onPress={async () => {
              await restoreItems(selectedItems.map(refOf));
              setSelection(null);
            }}
          />
          <Button
            label="Delete permanently"
            icon={Trash2}
            size="sm"
            variant="danger"
            disabled={!selectedItems.length}
            onPress={async () => {
              if (await purgeItems(selectedItems)) setSelection(null);
            }}
          />
        </>
      ) : (
        <SelectionActions
          items={selectedItems}
          onDone={() => setSelection(null)}
        />
      )}
    </View>
  ) : null;

  const toolbar = (
    <View style={styles.toolbar}>
      <View style={[styles.search, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
        <Search size={iconSize.sm} color={colors.textMuted} strokeWidth={iconStroke} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={`Search ${title === 'All notes' ? 'notes' : title}`}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Search this view"
          returnKeyType="search"
          style={[styles.searchInput, { color: colors.text }]}
        />
        {search ? <IconButton icon={X} label="Clear search" size={32} onPress={() => setSearch('')} /> : null}
      </View>
      {inTrash ? null : (
        <MenuButtonLabeled icon={ArrowDownUp} label={SORT_LABELS[view.type === 'recent' ? 'opened' : sort]} entries={sortMenu} disabled={view.type === 'recent'} />
      )}
      <View style={[styles.segment, { borderColor: colors.hairline, backgroundColor: colors.raised }]}>
        <IconButton icon={LayoutGrid} label="Grid" size={36} selected={layoutMode === 'grid'} onPress={() => setPrefs({ layout: 'grid' })} />
        <IconButton icon={List} label="List" size={36} selected={layoutMode === 'list'} onPress={() => setPrefs({ layout: 'list' })} />
      </View>
      <IconButton
        icon={Rows3}
        label={density === 'compact' ? 'Comfortable spacing' : 'Compact spacing'}
        selected={density === 'compact'}
        onPress={() => setPrefs({ density: density === 'compact' ? 'comfortable' : 'compact' })}
      />
      <Button label="Select" icon={ListChecks} size="sm" variant="ghost" disabled={!list.length} onPress={() => setSelection(new Set())} />
      {currentFolder ? <MenuButton icon={Ellipsis} label={`Options for folder ${currentFolder.name}`} entries={() => folderMenu(currentFolder)} /> : null}
      {currentTag ? <MenuButton icon={Ellipsis} label={`Options for tag ${currentTag.name}`} entries={() => tagMenu(currentTag)} /> : null}
      {inTrash ? (
        <Button label="Empty trash" icon={Trash2} size="sm" variant="danger" disabled={!counts.data?.trash} onPress={() => void emptyTrash(counts.data?.trash ?? 0)} />
      ) : null}
    </View>
  );

  const header = (
    <View style={{ paddingTop: insets.top + (isTablet ? space[5] : space[3]), paddingHorizontal: gutter, gap: space[3] }}>
      <View style={styles.titleRow}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          {crumbs.length ? <Breadcrumb crumbs={crumbs} onAll={() => changeView({ type: 'all' })} onFolder={(id) => changeView({ type: 'folder', folderId: id })} /> : null}
          <View style={styles.titleLine}>
            <Text variant="heading" accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1 }}>
              {title}
            </Text>
            {meta ? (
              <Text variant="mono" tone="muted" tabular numberOfLines={1}>
                {meta}
              </Text>
            ) : null}
          </View>
        </View>
        {inTrash ? null : (
          <View style={styles.actions}>
            {pdfSupported ? <Button label="Import PDFs" icon={FileUp} size="sm" loading={importing} onPress={importPdfs} /> : null}
            <MenuButtonLabeled icon={Plus} label="New" entries={newMenu} primary />
          </View>
        )}
      </View>
      {railBeside ? null : (
        <LibraryChips view={view} onChange={changeView} counts={counts.data} tags={tagList} currentName={currentFolder?.name ?? currentTag?.name ?? null} />
      )}
      {selectionBar ?? toolbar}
    </View>
  );

  // ---- list header and empty states

  const folderHeader =
    (currentFolder && subfolders.length) || (inTrash && visibleTrashedFolders.length) ? (
      <View style={{ paddingHorizontal: layoutMode === 'grid' ? GAP / 2 : 0, paddingBottom: space[3] }}>
        {currentFolder && subfolders.length ? (
          <View style={styles.folderGrid}>
            {subfolders.map((f) => (
              <View key={f.id} style={{ width: Math.min(280, Math.max(180, listWidth / Math.max(2, Math.floor(listWidth / 240)) - GAP)) }}>
                <FolderTile folder={f} onPress={() => changeView({ type: 'folder', folderId: f.id })} menu={() => folderMenu(f)} />
              </View>
            ))}
          </View>
        ) : null}
        {inTrash
          ? visibleTrashedFolders.map((f) => <TrashedFolderRow key={f.id} folder={f} menu={() => trashedFolderMenu(f)} />)
          : null}
      </View>
    ) : null;
  const listHeader =
    view.type === 'recent' && !query ? (
      <View style={{ paddingHorizontal: layoutMode === 'grid' ? GAP / 2 : 0 }}>
        <RecentlyClosed />
        {folderHeader}
      </View>
    ) : (
      folderHeader
    );

  const empty = (() => {
    if (items.error && !items.data) {
      return (
        <EmptyState
          icon={TriangleAlert}
          title="Notes could not be loaded"
          body={readableError(items.error)}
          action={<Button label="Try again" onPress={items.reload} />}
        />
      );
    }
    if (items.loading) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.textMuted} />
        </View>
      );
    }
    if (query) return <EmptyState icon={SearchX} title={`Nothing matches ${query}`} body={`Searched titles, PDF file names and tags in ${title}.`} />;
    if (inTrash) {
      return visibleTrashedFolders.length ? null : (
        <EmptyState icon={Trash2} title="The trash is empty" body="Notes, PDFs and folders you delete wait here until you restore them or delete them permanently." />
      );
    }
    if (view.type === 'folder' && subfolders.length) {
      return (
        <Text variant="small" tone="muted" style={{ padding: space[2] }}>
          No notes directly in this folder.
        </Text>
      );
    }
    const createActions = (
      <View style={styles.emptyActions}>
        <Button
          label="New notebook"
          icon={NotebookPen}
          variant="primary"
          onPress={() => router.push({ pathname: '/notebook-form', params: currentFolder ? { folderId: currentFolder.id } : {} })}
        />
        {pdfSupported ? <Button label="Import PDFs" icon={FileUp} loading={importing} onPress={importPdfs} /> : null}
      </View>
    );
    switch (view.type) {
      case 'recent':
        return <EmptyState icon={Clock} title="Nothing opened yet" body="Notebooks and PDFs you open appear here, newest first." />;
      case 'favorites':
        return <EmptyState icon={Star} title="No favourites" body="Add a note to favourites from its menu to keep it one tap away." />;
      case 'tag':
        return <EmptyState icon={TagIcon} title="No notes with this tag" body="Add the tag to notes from their menu, or select several and use Tags." />;
      case 'folder':
        return <EmptyState icon={FolderOpen} title="This folder is empty" body="Create a notebook or import PDFs here, or move notes in from their menu." action={createActions} />;
      default:
        return (
          <EmptyState
            icon={Library}
            title="No notes yet"
            body="Handwritten notebooks and imported PDFs live here together. Ink is stored as editable strokes, and imported PDFs are kept unchanged."
            action={createActions}
          />
        );
    }
  })();

  const body = folderMissing ? (
    <EmptyState
      icon={FolderOpen}
      title="This folder is no longer here"
      body="It was moved to the trash or deleted."
      action={<Button label="Show all notes" onPress={() => changeView({ type: 'all' })} />}
    />
  ) : (
    <View style={[styles.listHost, layoutMode === 'grid' ? { marginHorizontal: -GAP / 2 } : [styles.listCard, { backgroundColor: colors.surface, borderColor: colors.hairline }]]}>
      <FlashList
        key={`${layoutMode}-${columns}`}
        data={list}
        renderItem={renderItem}
        keyExtractor={itemKey}
        numColumns={columns}
        extraData={{ selection, density, cardWidth, inTrash, key }}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingBottom: insets.bottom + space[10] }}
        keyboardShouldPersistTaps="handled"
        drawDistance={600}
      />
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {header}
      <View style={[styles.main, { paddingHorizontal: gutter }]}>
        {railBeside ? (
          <LibraryRail
            view={view}
            onChange={changeView}
            folders={folderList}
            tags={tagList}
            counts={counts.data}
            collapsed={collapsed}
            onToggleCollapsed={toggleCollapsed}
            folderMenu={folderMenu}
            tagMenu={tagMenu}
            onNewFolder={() => newFolder(null)}
          />
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>{body}</View>
      </View>
      <LibraryOverlayHost />
    </View>
  );
}

/** Bulk actions for the selected (live) items. */
function SelectionActions({ items, onDone }: { items: LibraryItem[]; onDone: () => void }) {
  const refs = items.map(refOf);
  const notebooks = items.filter((i) => i.kind === 'notebook');
  const allFavourite = items.length > 0 && items.every((i) => i.isFavorite);
  const none = !items.length;
  return (
    <View style={styles.actions}>
      {items.length === 1 ? (
        <Button
          label="Rename"
          icon={Pencil}
          size="sm"
          onPress={() =>
            openPrompt({ title: 'Rename', label: 'Title', initial: items[0]!.title, confirmLabel: 'Rename', onSubmit: (v) => renameItem(refs[0]!, v) })
          }
        />
      ) : null}
      <Button
        label="Move"
        icon={FolderInput}
        size="sm"
        disabled={none}
        onPress={() =>
          pickFolder({
            title: `Move ${countLabel(items.length, 'item')}`,
            rootLabel: 'No folder',
            onPick: async (id, name) => {
              await moveItems(refs, id, name);
              onDone();
            },
          })
        }
      />
      <Button
        label="Duplicate"
        icon={Copy}
        size="sm"
        disabled={!notebooks.length}
        accessibilityHint="Duplicates the selected notebooks. PDFs are not duplicated."
        onPress={async () => {
          await duplicateNotebooks(notebooks.map((n) => n.id));
          onDone();
        }}
      />
      <Button
        label={allFavourite ? 'Unfavourite' : 'Favourite'}
        icon={Star}
        size="sm"
        disabled={none}
        onPress={() => void setFavorite(refs, !allFavourite)}
      />
      <Button label="Tags" icon={TagIcon} size="sm" disabled={none} onPress={() => editTags(items)} />
      <Button
        label="Move to trash"
        icon={Trash2}
        size="sm"
        variant="danger"
        disabled={none}
        onPress={async () => {
          if (await trashItems(refs)) onDone();
        }}
      />
    </View>
  );
}

/** A small labelled button that opens a menu anchored to itself. */
function MenuButtonLabeled({
  icon: Icon,
  label,
  entries,
  disabled,
  primary,
}: {
  icon: LucideIcon;
  label: string;
  entries: () => MenuEntry[];
  disabled?: boolean;
  primary?: boolean;
}) {
  const { colors } = useTheme();
  const ref = useRef<ComponentRef<typeof PressableScale>>(null);
  const fg = primary ? colors.onPrimary : colors.textSecondary;
  return (
    <PressableScale
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens a menu"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => ref.current?.measureInWindow((x, y, width, height) => openMenu({ x, y, width, height }, entries()))}
      style={({ pressed }) => [
        styles.menuLabeled,
        {
          backgroundColor: primary ? (pressed ? colors.primaryPressed : colors.primary) : pressed ? colors.pressed : 'transparent',
          borderColor: primary ? 'transparent' : colors.hairline,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Icon size={iconSize.sm} color={fg} strokeWidth={iconStroke} />
      <Text variant="label" style={{ color: primary ? colors.onPrimary : colors.text }} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

function Breadcrumb({ crumbs, onAll, onFolder }: { crumbs: Folder[]; onAll: () => void; onFolder: (id: string) => void }) {
  const { colors } = useTheme();
  const parents = crumbs.slice(0, -1);
  return (
    <View style={styles.crumbs} accessibilityRole="toolbar" accessibilityLabel="Folder path">
      <Crumb label="All notes" onPress={onAll} />
      {parents.map((c) => (
        <View key={c.id} style={styles.crumbs}>
          <ChevronRight size={14} color={colors.textMuted} strokeWidth={iconStroke} />
          <Crumb label={c.name} onPress={() => onFolder(c.id)} />
        </View>
      ))}
      <ChevronRight size={14} color={colors.textMuted} strokeWidth={iconStroke} />
    </View>
  );
}

function Crumb({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale static accessibilityRole="link" accessibilityLabel={label} hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }} onPress={onPress}>
      <Text variant="small" tone="secondary" numberOfLines={1} style={{ maxWidth: 200 }}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[4], flexWrap: 'wrap' },
  titleLine: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap', paddingBottom: space[3] },
  search: {
    flexGrow: 1,
    flexBasis: 220,
    maxWidth: 420,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 40,
    paddingLeft: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, height: 40, fontFamily: fontFamily.regular, fontSize: 15, paddingVertical: 0 },
  segment: { flexDirection: 'row', borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: 1 },
  menuLabeled: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    height: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  main: { flex: 1, flexDirection: 'row', gap: space[5] },
  listHost: { flex: 1 },
  listCard: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', marginBottom: space[4] },
  folderGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  loading: { paddingVertical: space[16], alignItems: 'center' },
  emptyActions: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap', justifyContent: 'center' },
  crumbs: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexWrap: 'wrap' },
});
