import { useEffect } from 'react';

import { db } from '@/database/client';
import { progressRepo } from '@/database/repositories/progress';
import { useDataStore } from '@/stores/dataStore';
import { showToast } from '@/stores/overlayStore';
import { useSettingsStore } from '@/stores/settingsStore';

import { ACHIEVEMENTS, questLabel } from './rules';

let running: Promise<void> | null = null;

/**
 * Completes quests and unlocks achievements as study activity is recorded,
 * wherever it happens in the app. Mounted once at the root; renders nothing.
 */
export function ProgressSync() {
  const activityVersion = useDataStore((s) => s.versions.sessions + s.versions.flashcards + s.versions.practice + s.versions.notebooks + s.versions.documents);
  useEffect(() => {
    const t = setTimeout(() => {
      if (running) return;
      running = (async () => {
        try {
          const s = useSettingsStore.getState().settings;
          const result = await progressRepo.sync(db(), Date.now(), {
            weekStartsOn: s.weekStartsOn,
            dailyGoalMinutes: s.dailyGoalMinutes,
            weeklyGoalMinutes: s.weeklyGoalMinutes,
          });
          useDataStore.getState().invalidate('progress');
          const messages = [
            ...result.quests.map((q) => `Quest complete: ${questLabel(q.kind, q.target)} (+${q.reward} Facets)`),
            ...result.achievements.map((id) => {
              const a = ACHIEVEMENTS.find((x) => x.id === id)!;
              return `Achievement: ${a.title} (+${a.reward} Facets)`;
            }),
          ];
          if (messages.length) showToast({ message: messages.length === 1 ? messages[0]! : `${messages[0]} and ${messages.length - 1} more` });
        } catch {
          // Progression is never allowed to interrupt studying; the next change retries.
        } finally {
          running = null;
        }
      })();
    }, 600);
    return () => clearTimeout(t);
  }, [activityVersion]);
  return null;
}
