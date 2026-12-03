import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';
import type { SessionPlan } from '@/features/focus/smartSession';

const STORAGE_KEY = 'focus.plan';

/** The smart-session plan attached to one focus session, with the blocks ticked off so far. */
export type ActivePlan = { focusId: string; plan: SessionPlan; done: string[] };

type SessionPlanStore = {
  current: ActivePlan | null;
  restored: boolean;
  restore: () => Promise<void>;
  attach: (focusId: string, plan: SessionPlan) => Promise<void>;
  toggle: (blockKey: string) => Promise<void>;
  clear: () => Promise<void>;
};

async function save(value: ActivePlan | null) {
  await settingsRepo.setRaw(db(), STORAGE_KEY, value);
}

export const useSessionPlanStore = create<SessionPlanStore>((set, get) => ({
  current: null,
  restored: false,
  restore: async () => {
    const saved = await settingsRepo.getRaw<ActivePlan>(db(), STORAGE_KEY);
    set({ current: saved ?? null, restored: true });
  },
  attach: async (focusId, plan) => {
    const next = { focusId, plan, done: [] };
    set({ current: next });
    await save(next);
  },
  toggle: async (blockKey) => {
    const cur = get().current;
    if (!cur) return;
    const done = cur.done.includes(blockKey) ? cur.done.filter((k) => k !== blockKey) : [...cur.done, blockKey];
    const next = { ...cur, done };
    set({ current: next });
    await save(next);
  },
  clear: async () => {
    set({ current: null });
    await save(null);
  },
}));
