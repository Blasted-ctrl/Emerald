import { useCallback, useEffect, useRef, useState } from 'react';

import { useDataStore, type Table } from '@/stores/dataStore';

export type QueryState<T> = {
  data: T | undefined;
  error: Error | null;
  /** True only until the first result arrives; refreshes keep showing old data. */
  loading: boolean;
  reload: () => void;
};

/**
 * Runs an async read and re-runs it whenever one of `tables` changes or a
 * value in `deps` changes. Stale responses from superseded runs are dropped.
 */
export function useQuery<T>(
  fetcher: () => Promise<T>,
  tables: readonly Table[],
  deps: readonly unknown[] = [],
): QueryState<T> {
  const version = useDataStore((s) => tables.reduce((sum, t) => sum + s.versions[t], 0));
  const [state, setState] = useState<{ data: T | undefined; error: Error | null; loading: boolean }>(
    { data: undefined, error: null, loading: true },
  );
  const [nonce, setNonce] = useState(0);
  const runId = useRef(0);
  const fetcherRef = useRef(fetcher);
  // Keep the latest closure without making it an effect dependency.
  // Declared before the fetch effect, so it runs first on every commit.
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    const id = ++runId.current;
    let cancelled = false;
    fetcherRef
      .current()
      .then((data) => {
        if (!cancelled && id === runId.current) setState({ data, error: null, loading: false });
      })
      .catch((e: unknown) => {
        if (!cancelled && id === runId.current)
          setState((s) => ({
            data: s.data,
            error: e instanceof Error ? e : new Error(String(e)),
            loading: false,
          }));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, nonce, ...deps]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, reload };
}
