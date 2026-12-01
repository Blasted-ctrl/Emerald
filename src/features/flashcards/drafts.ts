import { router } from 'expo-router';
import { create } from 'zustand';

import type { CardSource } from '@/database/repositories/flashcards';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

/** A card proposed by another feature (AI generation, tutor, notes) before it is saved. */
export type CardDraft = {
  front: string;
  back: string;
  topic?: string | null;
  sourceType: CardSource;
  sourceRef?: string | null;
};

export type DraftItem = CardDraft & { key: string };

type DraftState = {
  items: DraftItem[];
  /** Preferred target deck. */
  deckId: ID | null;
  /** Course to file a newly created deck under, and to prefer its decks. */
  courseId: ID | null;
  update: (key: string, patch: Partial<CardDraft>) => void;
  remove: (key: string) => void;
  clear: () => void;
};

export const useCardDrafts = create<DraftState>((set) => ({
  items: [],
  deckId: null,
  courseId: null,
  update: (key, patch) => set((s) => ({ items: s.items.map((d) => (d.key === key ? { ...d, ...patch } : d)) })),
  remove: (key) => set((s) => ({ items: s.items.filter((d) => d.key !== key) })),
  clear: () => set({ items: [], deckId: null, courseId: null }),
}));

/** Replaces the pending drafts without navigating. */
export function stageCardDrafts(drafts: CardDraft[], opts: { deckId?: ID; courseId?: ID | null } = {}): void {
  useCardDrafts.setState({
    items: drafts.map((d) => ({ ...d, key: createId() })),
    deckId: opts.deckId ?? null,
    courseId: opts.courseId ?? null,
  });
}

/**
 * Opens the draft review screen with these cards. The student picks or
 * creates a deck, edits or removes drafts, then saves them all.
 */
export function openCardDrafts(drafts: CardDraft[], opts?: { deckId?: ID; courseId?: ID | null }): void {
  stageCardDrafts(drafts, opts);
  // A root screen, so it opens over whatever is showing (tutor, split view, a document).
  router.push('/card-drafts');
}
