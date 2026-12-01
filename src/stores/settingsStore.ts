import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';
import { DEFAULT_SETTINGS, type AppSettings } from '@/types/models';

type SettingsState = {
  settings: AppSettings;
  loaded: boolean;
  load: () => Promise<void>;
  /** Optimistic: updates memory immediately, persists, reverts on failure. */
  update: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  load: async () => {
    const settings = await settingsRepo.load(db());
    set({ settings, loaded: true });
  },
  update: async (key, value) => {
    const previous = get().settings[key];
    set((s) => ({ settings: { ...s.settings, [key]: value } }));
    try {
      await settingsRepo.save(db(), key, value);
    } catch (e) {
      set((s) => ({ settings: { ...s.settings, [key]: previous } }));
      throw e;
    }
  },
}));

export function useSetting<K extends keyof AppSettings>(key: K): AppSettings[K] {
  return useSettingsStore((s) => s.settings[key]);
}
