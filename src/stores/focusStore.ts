import { create } from 'zustand';

import { db } from '@/database/client';
import { settingsRepo } from '@/database/repositories/settings';
import { progressRepo } from '@/database/repositories/progress';
import { studySessionsRepo } from '@/database/repositories/studySessions';
import {
  advance,
  pause as pauseState,
  phaseEndsAt,
  resume as resumeState,
  skipPhase,
  startFocus,
  stop as stopState,
  type FocusMode,
  type FocusState,
  type RecordedWork,
} from '@/features/focus/timer';
import { cancelScheduled, scheduleAt } from '@/services/notifications';
import type { FocusDefaults, ID } from '@/types/models';
import { xpForDay } from '@/features/progress/rules';
import { addDays, startOfDay } from '@/utils/date';
import { createId } from '@/utils/id';

import { mutate } from './dataStore';
import { showToast } from './overlayStore';

const STORAGE_KEY = 'focus.active';
const NOTIFICATION_KEY = 'focus.notification';

type FocusStore = {
  active: FocusState | null;
  restored: boolean;
  /** Restores a running session after a restart and catches up on missed phases. */
  restore: () => Promise<void>;
  start: (args: { mode: FocusMode; courseId: ID | null; goal: string; config: FocusDefaults }) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  skip: () => Promise<void>;
  stop: () => Promise<void>;
  /** Called by the ticker and on foreground: applies passed phase boundaries. */
  sync: () => Promise<void>;
};

async function persist(state: FocusState | null) {
  await settingsRepo.setRaw(db(), STORAGE_KEY, state);
}

async function record(work: RecordedWork[]) {
  if (!work.length) return;
  await mutate(['sessions'], async () => {
    for (const w of work) {
      await studySessionsRepo.create(db(), {
        courseId: w.courseId,
        kind: w.mode,
        startedAt: w.startedAt,
        endedAt: w.endedAt,
        durationSeconds: w.seconds,
        goal: w.goal,
        completed: w.completed,
      });
    }
  });
}

/** Keeps exactly one OS notification scheduled for the end of the running phase. */
async function rescheduleNotification(state: FocusState | null) {
  const previous = await settingsRepo.getRaw<string>(db(), NOTIFICATION_KEY);
  await cancelScheduled(previous);
  const endsAt = state ? phaseEndsAt(state) : null;
  let id: string | null = null;
  if (state && endsAt) {
    id =
      state.phase === 'work'
        ? await scheduleAt(endsAt, 'Focus block complete', 'Time for a break.')
        : await scheduleAt(endsAt, 'Break is over', 'Ready for the next focus block?');
  }
  await settingsRepo.setRaw(db(), NOTIFICATION_KEY, id);
}

/** Today's XP, used to show what a finished session earned (after daily caps). */
async function xpToday(now: number): Promise<number> {
  try {
    const days = await progressRepo.activity(db(), startOfDay(now), addDays(startOfDay(now), 1));
    return days.length ? xpForDay(days[0]!).total : 0;
  } catch {
    return 0;
  }
}

export const useFocusStore = create<FocusStore>((set, get) => {
  /** Single write path: persist, reschedule, record, publish. */
  const commit = async (next: FocusState | null, recorded: RecordedWork[] = []) => {
    set({ active: next });
    await persist(next);
    await record(recorded);
    await rescheduleNotification(next);
  };

  return {
    active: null,
    restored: false,

    restore: async () => {
      const saved = await settingsRepo.getRaw<FocusState>(db(), STORAGE_KEY);
      set({ active: saved ?? null, restored: true });
      if (saved) await get().sync();
    },

    start: async ({ mode, courseId, goal, config }) => {
      const current = get().active;
      if (current) {
        await commit(null, [stopState(current, Date.now())].filter(Boolean) as RecordedWork[]);
      }
      await commit(startFocus({ id: createId(), mode, courseId, goal, config, now: Date.now() }));
    },

    pause: async () => {
      const s = get().active;
      if (s) await commit(pauseState(s, Date.now()));
    },

    resume: async () => {
      const s = get().active;
      if (s) await commit(resumeState(s, Date.now()));
    },

    skip: async () => {
      const s = get().active;
      if (!s) return;
      const { state, recorded } = skipPhase(s, Date.now());
      await commit(state, recorded);
    },

    stop: async () => {
      const s = get().active;
      if (!s) return;
      const now = Date.now();
      const work = stopState(s, now);
      const before = work ? await xpToday(now) : 0;
      await commit(null, work ? [work] : []);
      if (work) {
        const gained = (await xpToday(now)) - before;
        showToast({ message: `Logged ${Math.round(work.seconds / 60)} min of study${gained > 0 ? ` (+${gained} XP)` : ''}` });
      }
    },

    sync: async () => {
      const s = get().active;
      if (!s) return;
      const { state, recorded } = advance(s, Date.now());
      if (state !== s) {
        await commit(state, recorded);
        if (recorded.length) showToast({ message: 'Focus block complete. Break started' });
      }
    },
  };
});
