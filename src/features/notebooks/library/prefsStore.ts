import { create } from 'zustand';

import { db } from '@/database/client';
import type { LibrarySort } from '@/database/repositories/notesLibrary';
import { settingsRepo } from '@/database/repositories/settings';

export type LibraryLayout = 'grid' | 'list';
export type LibraryDensity = 'comfortable' | 'compact';

export type LibraryPrefs = {
  layout: LibraryLayout;
  density: LibraryDensity;
  sort: LibrarySort;
  /** Folder ids collapsed in the folder tree. */
  collapsed: string[];
};

const KEY = 'notes.library';
const DEFAULTS: LibraryPrefs = { layout: 'grid', density: 'comfortable', sort: 'opened', collapsed: [] };
const SORTS: readonly LibrarySort[] = ['opened', 'edited', 'name', 'created'];

type Store = LibraryPrefs & {
  loaded: boolean;
  load: () => Promise<void>;
  set: (patch: Partial<LibraryPrefs>) => void;
  toggleCollapsed: (folderId: string) => void;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persist(s: LibraryPrefs) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    settingsRepo.setRaw(db(), KEY, s).catch(() => undefined);
  }, 300);
}

const snapshot = (s: Store): LibraryPrefs => ({ layout: s.layout, density: s.density, sort: s.sort, collapsed: s.collapsed });

/** View preferences for the notes library, kept between launches. */
export const useLibraryPrefs = create<Store>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  load: async () => {
    if (get().loaded) return;
    const saved = await settingsRepo.getRaw<Partial<LibraryPrefs>>(db(), KEY).catch(() => null);
    set({
      layout: saved?.layout === 'list' ? 'list' : 'grid',
      density: saved?.density === 'compact' ? 'compact' : 'comfortable',
      sort: saved?.sort && SORTS.includes(saved.sort) ? saved.sort : DEFAULTS.sort,
      collapsed: Array.isArray(saved?.collapsed) ? saved.collapsed.filter((c) => typeof c === 'string') : [],
      loaded: true,
    });
  },
  set: (patch) => {
    set(patch);
    persist(snapshot(get()));
  },
  toggleCollapsed: (folderId) => {
    const c = get().collapsed;
    set({ collapsed: c.includes(folderId) ? c.filter((x) => x !== folderId) : [...c, folderId] });
    persist(snapshot(get()));
  },
}));
