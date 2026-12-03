import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { db } from '@/database/client';
import { studioRepo } from '@/database/repositories/studio';

/**
 * The learner's progress on one output (predictions, hints, audio position),
 * kept in memory and written back shortly after each change. Writing state
 * does not reorder the Studio list and does not reload the output.
 */
export function useArtifactState<T>(artifactId: string, initial: () => T): [T, (next: T | ((prev: T) => T)) => void] {
  const [state, setState] = useState<T>(initial);
  const pending = useRef<T | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const value = pending.current;
    pending.current = null;
    if (value !== null) studioRepo.saveState(db(), artifactId, value).catch((e: unknown) => console.warn('[studio] progress not saved', e));
  }, [artifactId]);

  // Write anything outstanding when the output closes, or when the app is
  // backgrounded (the system may end it before the timer fires).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') flush();
    });
    return () => {
      sub.remove();
      flush();
    };
  }, [flush]);

  const update = useCallback(
    (next: T | ((prev: T) => T)) => {
      setState((prev) => {
        const value = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        pending.current = value;
        return value;
      });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 500);
    },
    [flush],
  );

  return [state, update];
}

/** Reads an array of `n` items from stored state, padding with `fill`. */
export function storedArray<T>(raw: unknown, key: string, n: number, fill: T, check: (v: unknown) => v is T): T[] {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>)[key] : undefined;
  const arr = Array.isArray(source) ? source : [];
  return Array.from({ length: n }, (_, i) => (check(arr[i]) ? (arr[i] as T) : fill));
}

export const isString = (v: unknown): v is string => typeof v === 'string';
export const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
