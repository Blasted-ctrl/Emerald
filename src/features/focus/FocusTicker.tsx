import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useFocusStore } from '@/stores/focusStore';

/**
 * Applies passed phase boundaries while the app is open, and immediately when
 * it returns to the foreground. Correctness never depends on this ticking:
 * state is timestamp-based and is also caught up on restore.
 */
export function FocusTicker() {
  const running = useFocusStore((s) => !!s.active && s.active.pausedAt == null && s.active.mode === 'pomodoro');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') useFocusStore.getState().sync();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      useFocusStore.getState().sync();
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  return null;
}
