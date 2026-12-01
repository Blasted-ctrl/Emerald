import type { DueCount, Flashcard } from '@/database/repositories/flashcards';

import { CardState, formatInterval, NEW_CARDS_PER_DAY, STATE_LABELS, type Grade } from './srs';

export const GRADE_LABELS: Record<Grade, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };

export function stateLabel(card: Pick<Flashcard, 'state'>): string {
  return STATE_LABELS[card.state] ?? 'Unknown';
}

/** "New", "Due now", "Due in 3d", "Suspended". */
export function dueLabel(card: Pick<Flashcard, 'state' | 'dueAt' | 'suspended'>, now: number): string {
  if (card.suspended) return 'Suspended';
  if (card.state === CardState.New) return 'New';
  const diff = card.dueAt - now;
  return diff <= 0 ? 'Due now' : `Due in ${formatInterval(diff)}`;
}

export function percent(value: number | null): string {
  return value == null ? '–' : `${Math.round(value * 100)}%`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "4s", "1m 20s". */
export function formatSeconds(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
}

/**
 * Why there is nothing to study, or null when there is. Uses the deck's cards
 * to say when the next one comes due.
 */
export function nothingDueReason(cards: readonly Flashcard[], due: DueCount, now: number): string | null {
  if (due.total > 0) return null;
  const active = cards.filter((c) => !c.suspended);
  if (!cards.length) return 'Add cards to start studying';
  if (!active.length) return 'Every card in this deck is suspended';
  const hasNew = active.some((c) => c.state === CardState.New);
  const next = active.filter((c) => c.state !== CardState.New && c.dueAt > now).reduce<number | null>((min, c) => (min == null || c.dueAt < min ? c.dueAt : min), null);
  const nextText = next != null ? `Next card due in ${formatInterval(next - now)}` : null;
  if (hasNew) return [`Today's ${NEW_CARDS_PER_DAY} new cards are done`, nextText].filter(Boolean).join('. ');
  return nextText ?? 'Nothing is due';
}
