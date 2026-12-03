import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';

import type { ActiveModel, ModelKey, Privacy, ProviderChoice, ServerProvider } from './client';

/**
 * Where the AI server is and how to authenticate. The address, preferred
 * model tier and routing preference (provider, model override, privacy) live
 * in the settings table, together with the providers the server last
 * reported and the model of the last answer; the access token lives in the
 * device's secure storage (Android Keystore), never in SQLite or the bundle.
 */
const KEY = 'ai.connection';
const TOKEN_KEY = 'emerald.ai.token';

type Stored = {
  serverUrl: string;
  model: ModelKey;
  /** 'auto' lets the server choose by capability and its preference order. */
  provider: ProviderChoice;
  /** A specific model of `provider`, or null for the provider's model for the tier. */
  providerModel: string | null;
  privacy: Privacy;
  /** What the server reported at the last successful check (no secrets). */
  serverProviders: ServerProvider[];
  /** The provider and model that produced the last answer. */
  lastActive: (ActiveModel & { at: number }) | null;
};

type State = Stored & {
  hasToken: boolean;
  loaded: boolean;
  load: () => Promise<void>;
  save: (patch: Partial<Stored>) => Promise<void>;
  setToken: (token: string | null) => Promise<void>;
  getToken: () => Promise<string | null>;
  /** Records the model of the latest answer (called by the AI client). */
  noteActive: (active: ActiveModel) => void;
};

const PROVIDER_CHOICES: readonly ProviderChoice[] = ['auto', 'openai', 'anthropic', 'gemini', 'openrouter', 'ollama'];

/** Reads stored settings defensively; anything unknown falls back to a default. */
export function parseStored(stored: Partial<Record<keyof Stored, unknown>> | null | undefined, fallbackUrl: string): Stored {
  const s = stored ?? {};
  const model = s.model === 'fast' || s.model === 'best' ? s.model : 'standard';
  const provider = PROVIDER_CHOICES.includes(s.provider as ProviderChoice) ? (s.provider as ProviderChoice) : 'auto';
  const lastActive = s.lastActive as Stored['lastActive'] | undefined;
  return {
    serverUrl: typeof s.serverUrl === 'string' ? s.serverUrl : fallbackUrl,
    model,
    provider,
    providerModel: provider !== 'auto' && typeof s.providerModel === 'string' && s.providerModel ? s.providerModel : null,
    privacy: s.privacy === 'local-only' ? 'local-only' : 'any',
    serverProviders: Array.isArray(s.serverProviders) ? (s.serverProviders as ServerProvider[]) : [],
    lastActive: lastActive && typeof lastActive.model === 'string' ? lastActive : null,
  };
}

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

const persisted = (s: Stored): Stored => ({
  serverUrl: s.serverUrl,
  model: s.model,
  provider: s.provider,
  providerModel: s.providerModel,
  privacy: s.privacy,
  serverProviders: s.serverProviders,
  lastActive: s.lastActive,
});

export const useAiConnection = create<State>((set, get) => ({
  serverUrl: '',
  model: 'standard',
  provider: 'auto',
  providerModel: null,
  privacy: 'any',
  serverProviders: [],
  lastActive: null,
  hasToken: false,
  loaded: false,
  load: async () => {
    const stored = await settingsRepo.getRaw<Partial<Record<keyof Stored, unknown>>>(db(), KEY);
    const token = await readToken().catch(() => null);
    set({ ...parseStored(stored, defaultUrl()), hasToken: !!token, loaded: true });
  },
  save: async (patch) => {
    set(patch);
    await settingsRepo.setRaw(db(), KEY, persisted(get()));
  },
  noteActive: (active) => {
    const prev = get().lastActive;
    if (prev && prev.model === active.model && prev.provider === active.provider && prev.note === active.note) return;
    const lastActive = { ...active, at: Date.now() };
    set({ lastActive });
    // Best effort: the display survives a restart; a failed write changes nothing else.
    // Never write before load, or the stored address would be overwritten with defaults.
    if (get().loaded) settingsRepo.setRaw(db(), KEY, persisted(get())).catch(() => undefined);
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
