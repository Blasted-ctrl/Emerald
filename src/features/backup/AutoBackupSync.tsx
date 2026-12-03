import { useEffect } from 'react';
import { AppState } from 'react-native';

import { db } from '@/database/client';
import { inkRepo } from '@/database/repositories/ink';
import { removeUnusedImages } from '@/features/ink/imageFiles';
import { runScheduledBackupIfDue } from '@/services/backup';
import { useDataStore } from '@/stores/dataStore';

/** Wait after start-up (and after returning to the app) so a backup never competes with opening a notebook. */
const DELAY_MS = 20_000;

let running = false;

async function runIfDue() {
  if (running) return;
  running = true;
  try {
    const made = await runScheduledBackupIfDue();
    // The settings screen lists automatic backups; tell it one was added.
    if (made) useDataStore.getState().invalidate('settings');
  } finally {
    running = false;
  }
}

/**
 * Makes scheduled automatic backups (when the app starts and when it comes
 * back to the foreground) and clears out pictures no notebook page uses.
 * Mounted once at the root; renders nothing.
 */
export function AutoBackupSync() {
  useEffect(() => {
    // Pictures removed from pages stay on disk while undo could bring them back;
    // at start-up no editor holds history, so unused ones can go.
    removeUnusedImages((files) => inkRepo.unusedImageFiles(db(), files)).catch((e) =>
      console.warn('[images] cleanup skipped', e),
    );
    let timer: ReturnType<typeof setTimeout> | null = setTimeout(runIfDue, DELAY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(runIfDue, DELAY_MS);
    });
    return () => {
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return null;
}
