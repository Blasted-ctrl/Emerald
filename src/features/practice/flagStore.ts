import { create } from 'zustand';

/**
 * Questions flagged for review during an attempt. Kept in memory for the app
 * session (the schema has no column for it); answers themselves are saved to
 * the database as they change.
 */
type FlagState = {
  flags: Record<string, string[]>;
  toggle: (attemptId: string, questionId: string) => void;
  clear: (attemptId: string) => void;
};

export const useFlagStore = create<FlagState>((set) => ({
  flags: {},
  toggle: (attemptId, questionId) =>
    set((s) => {
      const current = s.flags[attemptId] ?? [];
      const next = current.includes(questionId) ? current.filter((q) => q !== questionId) : [...current, questionId];
      return { flags: { ...s.flags, [attemptId]: next } };
    }),
  clear: (attemptId) =>
    set((s) => {
      const { [attemptId]: _removed, ...rest } = s.flags;
      return { flags: rest };
    }),
}));

const EMPTY: string[] = [];

export function useFlags(attemptId: string): string[] {
  return useFlagStore((s) => s.flags[attemptId] ?? EMPTY);
}
