import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';
import { LIVE_DEFAULTS } from '@/features/ask/live';

/**
 * Source and assistance preferences. Everything that sends material to the
 * AI server in the background is off until the student turns it on:
 * - semanticSearch: embeddings of indexed text, computed on the AI server.
 * - readHandwriting: AI transcription of handwritten pages for search.
 * - live: live assistance while writing (see features/ask/live).
 * Keyword search over PDFs and typed notes works offline without any of them.
 */
export type SourcePrefs = {
  semanticSearch: boolean;
  readHandwriting: boolean;
  live: {
    enabled: boolean;
    /** Seconds without new ink before a check. */
    delaySec: number;
    maxPerHour: number;
  };
};

export const DEFAULT_SOURCE_PREFS: SourcePrefs = {
  semanticSearch: false,
  readHandwriting: false,
  live: { enabled: false, delaySec: LIVE_DEFAULTS.delayMs / 1000, maxPerHour: LIVE_DEFAULTS.maxPerHour },
};

const KEY = 'sources.prefs';

export const LIVE_DELAYS = [4, 8, 15] as const;
export const LIVE_LIMITS = [6, 12, 30] as const;

/** Keeps stored values inside the allowed choices. */
export function sanitizePrefs(stored: Partial<SourcePrefs> | null | undefined): SourcePrefs {
  const live: Partial<SourcePrefs['live']> = stored?.live ?? {};
  const pick = <T extends number>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
  return {
    semanticSearch: stored?.semanticSearch === true,
    readHandwriting: stored?.readHandwriting === true,
    live: {
      enabled: live.enabled === true,
      delaySec: pick(live.delaySec, LIVE_DELAYS, 8),
      maxPerHour: pick(live.maxPerHour, LIVE_LIMITS, 12),
    },
  };
}

type Store = SourcePrefs & {
  loaded: boolean;
  load: () => Promise<void>;
  update: (patch: Partial<Omit<SourcePrefs, 'live'>> & { live?: Partial<SourcePrefs['live']> }) => Promise<void>;
};

export const useSourcePrefs = create<Store>((set, get) => ({
  ...DEFAULT_SOURCE_PREFS,
  loaded: false,
  load: async () => {
    const stored = await settingsRepo.getRaw<Partial<SourcePrefs>>(db(), KEY);
    set({ ...sanitizePrefs(stored), loaded: true });
  },
  update: async (patch) => {
    const s = get();
    const next = sanitizePrefs({
      semanticSearch: patch.semanticSearch ?? s.semanticSearch,
      readHandwriting: patch.readHandwriting ?? s.readHandwriting,
      live: { ...s.live, ...(patch.live ?? {}) },
    });
    set(next);
    await settingsRepo.setRaw(db(), KEY, next);
  },
}));
