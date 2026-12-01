import { useSyncExternalStore } from 'react';

/**
 * Shared wall clock. One interval for the whole app, started only while some
 * component is subscribed. Components read time through this hook instead of
 * calling Date.now() during render, which keeps rendering pure.
 *
 * Display-only: anything that must be correct (timers, logging) derives from
 * stored timestamps, so a delayed tick never causes drift.
 */
const TICK_MS = 1000;
let current = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    current = Date.now();
    timer = setInterval(() => {
      current = Date.now();
      listeners.forEach((l) => l());
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const noopSubscribe = () => () => undefined;

/**
 * Current time rounded down to `resolutionMs`. Components only re-render when
 * the rounded value changes, so `useNow(60_000)` updates once a minute.
 * Pass `active = false` to freeze (e.g. a paused timer).
 */
export function useNow(resolutionMs = 1000, active = true): number {
  return useSyncExternalStore(
    active ? subscribe : noopSubscribe,
    () => Math.floor(current / resolutionMs) * resolutionMs,
    () => Math.floor(current / resolutionMs) * resolutionMs,
  );
}

/** For event handlers and async code (not render). */
export function refreshNow(): number {
  current = Date.now();
  return current;
}
