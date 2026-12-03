import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useSettingsStore } from '@/stores/settingsStore';

/**
 * Global shortcuts with a hardware keyboard: Ctrl/⌘+K opens search and
 * commands, Ctrl/⌘+B collapses the sidebar. Implemented where the platform
 * exposes global key events (the browser build). Android only delivers key
 * events to the focused view, so on the tablet the same commands are reached
 * from the Search row in the sidebar.
 */
export function KeyboardShortcuts() {
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        router.push('/search');
      } else if (key === 'b') {
        e.preventDefault();
        const { settings, update } = useSettingsStore.getState();
        update('sidebarCollapsed', !settings.sidebarCollapsed).catch(() => undefined);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);
  return null;
}
