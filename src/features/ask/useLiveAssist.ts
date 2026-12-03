import { useEffect, useRef, useState } from 'react';

import { db } from '@/database/client';
import { inkRepo } from '@/database/repositories/ink';
import type { NotebookPage } from '@/database/repositories/notebooks';
import { useSourcePrefs } from '@/features/sources/prefs';
import { useAiConnection } from '@/services/ai/connection';

import { anchorFromBounds } from './layer';
import { featureGate, LiveScheduler, type LiveSegment, type LiveStatus } from './live';
import { runLiveCheck } from './run';

async function strokesOf(pageId: string) {
  return (await inkRepo.load(db(), { kind: 'notebook', pageId })).strokes;
}

/**
 * Live assistance for an open notebook. Off unless turned on in Settings;
 * the scheduler handles debounce, dedupe, cancelling stale checks and the
 * hourly limit, and nothing is sent while the send gate is closed.
 */
export function useLiveAssist(args: { notebookId: string; pages: readonly NotebookPage[] | undefined; currentPage: number; inkVersion: number; paused: boolean }) {
  const enabled = useSourcePrefs((s) => s.live.enabled);
  const delaySec = useSourcePrefs((s) => s.live.delaySec);
  const maxPerHour = useSourcePrefs((s) => s.live.maxPerHour);
  const [status, setStatus] = useState<LiveStatus>({ state: 'idle' });
  const scheduler = useRef<LiveScheduler | null>(null);
  const pagesRef = useRef(args.pages);
  const seen = useRef(new Set<string>());
  const lastVersion = useRef(args.inkVersion);

  useEffect(() => {
    pagesRef.current = args.pages;
  }, [args.pages]);

  const { notebookId } = args;
  useEffect(() => {
    if (!enabled) return;
    const s = new LiveScheduler(
      { delayMs: delaySec * 1000, minStrokes: 4, maxPerHour },
      {
        now: () => Date.now(),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
        segment: async (pageId, checked) => {
          const fresh = (await strokesOf(pageId)).filter((st) => !checked.has(st.id));
          if (!fresh.length) return null;
          const bbox = fresh.reduce(
            (b, st) => ({
              minX: Math.min(b.minX, st.bbox.minX),
              minY: Math.min(b.minY, st.bbox.minY),
              maxX: Math.max(b.maxX, st.bbox.maxX),
              maxY: Math.max(b.maxY, st.bbox.maxY),
            }),
            { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
          );
          return { strokeIds: fresh.map((st) => st.id), bbox } satisfies LiveSegment;
        },
        gate: () => featureGate(useAiConnection.getState(), 'vision'),
        check: async (pageId, segment, signal) => {
          const list = pagesRef.current ?? [];
          const index = list.findIndex((p) => p.id === pageId);
          const page = list[index];
          if (!page) return;
          await runLiveCheck({ notebookId, pageId, pageIndex: index, anchor: anchorFromBounds(segment.bbox, page), signal });
        },
        onStatus: setStatus,
        onError: () => setStatus({ state: 'idle' }),
      },
    );
    scheduler.current = s;
    seen.current = new Set();
    return () => {
      s.dispose();
      scheduler.current = null;
      setStatus({ state: 'idle' });
    };
  }, [enabled, delaySec, maxPerHour, notebookId]);

  // Ink already on a page when it is first seen is not checked.
  const pageId = args.pages?.[args.currentPage]?.id;
  useEffect(() => {
    const s = scheduler.current;
    if (!s || !pageId || seen.current.has(pageId)) return;
    seen.current.add(pageId);
    strokesOf(pageId)
      .then((strokes) =>
        s.markChecked(
          pageId,
          strokes.map((st) => st.id),
        ),
      )
      .catch(() => undefined);
  }, [pageId, enabled]);

  // New ink restarts the wait (and cancels a check in flight for that page).
  useEffect(() => {
    if (args.inkVersion === lastVersion.current) return;
    lastVersion.current = args.inkVersion;
    if (!args.paused && pageId) scheduler.current?.touch(pageId);
  }, [args.inkVersion, args.paused, pageId]);

  return { enabled, status };
}
