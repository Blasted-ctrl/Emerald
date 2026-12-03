import type { Evidence } from '@/features/knowledge/model';

export const DAY = 86_400_000;
export const T0 = new Date(2026, 10, 2, 12, 0, 0).getTime();

let seq = 0;

/** Evidence with sensible defaults: an independent, hint-free recall success now. */
export function ev(over: Partial<Evidence> = {}): Evidence {
  seq++;
  return {
    id: `e${String(seq).padStart(5, '0')}`,
    conceptId: 'c1',
    sourceKind: 'self_check',
    sourceId: null,
    occurredAt: T0,
    outcome: 1,
    independent: true,
    hintsUsed: 0,
    kind: 'recall',
    difficulty: null,
    confidence: null,
    delayDays: null,
    notes: '',
    ...over,
  };
}
