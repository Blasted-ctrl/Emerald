import { useEffect } from 'react';
import { AppState } from 'react-native';

import { refreshReminders } from '@/services/reminders';
import { useDataStore } from '@/stores/dataStore';

/**
 * Keeps scheduled reminders in step with the data: re-plans shortly after
 * events, assignments or exams change, and whenever the app comes back.
 */
export function RemindersSync() {
  const version = useDataStore((s) => s.versions.events + s.versions.assignments + s.versions.exams);

  useEffect(() => {
    const t = setTimeout(() => refreshReminders().catch(() => undefined), 1500);
    return () => clearTimeout(t);
  }, [version]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refreshReminders().catch(() => undefined);
    });
    return () => sub.remove();
  }, []);

  return null;
}
