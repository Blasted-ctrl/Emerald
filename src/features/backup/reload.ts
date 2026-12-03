import { useAiConnection } from '@/services/ai/connection';
import { useInkSettings } from '@/stores/inkSettingsStore';
import { useSettingsStore } from '@/stores/settingsStore';

/**
 * Re-reads the in-memory state that the boot path loads from the database,
 * so the screens that stay mounted show the restored data. A restart is
 * still recommended: some screens keep their own copies.
 */
export async function reloadAfterRestore(): Promise<void> {
  const steps = [
    () => useSettingsStore.getState().load(),
    () => useInkSettings.getState().load(),
    () => useAiConnection.getState().load(),
  ];
  for (const step of steps) {
    try {
      await step();
    } catch (e) {
      console.warn('[backup] reload after restore', e);
    }
  }
}
