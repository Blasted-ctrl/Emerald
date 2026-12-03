import { addDays, minutesOfDay } from '@/utils/date';

import type { Entry } from './entries';

/** Height of one hour in the day view. */
export const HOUR = 56;
const MIN_BLOCK = 22;

export type Placed = { entry: Entry; top: number; height: number; column: number; columns: number };

/**
 * Lays timed entries out side by side when they overlap: each cluster of
 * overlapping entries is split into columns. Pure, for tests.
 */
export function layoutTimed(entries: Entry[], dayStart: number, firstHour: number, lastHour: number): Placed[] {
  const startMin = firstHour * 60;
  const endMin = lastHour * 60;
  const items = entries
    .map((entry) => {
      const s = Math.max(startMin, entry.at <= dayStart ? 0 : minutesOfDay(entry.at));
      const rawEnd = entry.endAt && entry.endAt > entry.at ? (entry.endAt >= addDays(dayStart, 1) ? 24 * 60 : minutesOfDay(entry.endAt)) : s + 30;
      const e = Math.min(endMin, Math.max(rawEnd, s + 15));
      return { entry, s, e };
    })
    .sort((a, b) => a.s - b.s || b.e - a.e);

  const placed: Placed[] = [];
  let cluster: { item: (typeof items)[number]; column: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const columns = Math.max(1, ...cluster.map((c) => c.column + 1));
    for (const { item, column } of cluster) {
      placed.push({
        entry: item.entry,
        top: ((item.s - startMin) / 60) * HOUR,
        height: Math.max(MIN_BLOCK, ((item.e - item.s) / 60) * HOUR - 2),
        column,
        columns,
      });
    }
    cluster = [];
  };
  for (const item of items) {
    if (item.s >= clusterEnd && cluster.length) flush();
    const taken = new Set(cluster.filter((c) => c.item.e > item.s).map((c) => c.column));
    let column = 0;
    while (taken.has(column)) column++;
    cluster.push({ item, column });
    clusterEnd = Math.max(clusterEnd, item.e);
  }
  if (cluster.length) flush();
  return placed;
}
