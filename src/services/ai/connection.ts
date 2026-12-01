import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';

import type { ModelKey } from './client';

/**
 * Where the AI server is and how to authenticate. The address and preferred
 * model live in the settings table; the access token lives in the device's
 * secure storage (Android Keystore), never in SQLite or the app bundle.
 */
const KEY = 'ai.connection';
const TOKEN_KEY = 'emerald.ai.token';

type Stored = { serverUrl: string; model: ModelKey };

type State = Stored & {
  hasToken: boolean;
  loaded: boolean;
  load: () => Promise<void>;
  save: (patch: Partial<Stored>) => Promise<void>;
  setToken: (token: string | null) => Promise<void>;
  getToken: () => Promise<string | null>;
};

const defaultUrl = (): string => {
  const extra = Constants.expoConfig?.extra as { aiBaseUrl?: string } | undefined;
  return typeof extra?.aiBaseUrl === 'string' ? extra.aiBaseUrl : '';
};

let cachedToken: string | null | undefined;

async function readToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  if (Platform.OS === 'web') {
    cachedToken = null;
    return null;
  }
  cachedToken = await SecureStore.getItemAsync(TOKEN_KEY);
  return cachedToken;
}

export const useAiConnection = create<State>((set, get) => ({
  serverUrl: '',
  model: 'standard',
  hasToken: false,
  loaded: false,
  load: async () => {
    const stored = await settingsRepo.getRaw<Partial<Stored>>(db(), KEY);
    const token = await readToken().catch(() => null);
    set({
      serverUrl: stored?.serverUrl ?? defaultUrl(),
      model: stored?.model === 'fast' || stored?.model === 'best' ? stored.model : 'standard',
      hasToken: !!token,
      loaded: true,
    });
  },
  save: async (patch) => {
    set(patch);
    const { serverUrl, model } = get();
    await settingsRepo.setRaw(db(), KEY, { serverUrl, model });
  },
  setToken: async (token) => {
    const value = token?.trim() || null;
    if (Platform.OS !== 'web') {
      if (value) await SecureStore.setItemAsync(TOKEN_KEY, value);
      else await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
    // On web (development preview only) the token is kept in memory for the session.
    cachedToken = value;
    set({ hasToken: !!value });
  },
  getToken: readToken,
}));

/** True once an address and token are saved (it does not check they work). */
export function useAiConfigured(): boolean {
  return useAiConnection((s) => s.loaded && !!s.serverUrl && s.hasToken);
}
