import { create } from 'zustand';

/**
 * Table-level change tracking. Repositories stay pure; callers that write go
 * through `mutate`, which bumps the version of every table they touched. Any
 * `useQuery` that depends on one of those tables re-runs.
 */
export type Table =
  | 'courses'
  | 'meetings'
  | 'topics'
  | 'assignments'
  | 'exams'
  | 'semesters'
  | 'sessions'
  | 'notebooks'
  | 'documents'
  | 'flashcards'
  | 'practice'
  | 'conversations'
  | 'events'
  | 'progress'
  | 'recall'
  | 'knowledge'
  | 'formulas'
  | 'studio'
  | 'portfolio'
  | 'challenges'
  | 'workspaces'
  | 'observations'
  /** Code Lab snippets. */
  | 'snippets'
  | 'sources'
  | 'jobs'
  | 'suggestions'
  /** Note links, page bookmarks and recently closed notes. */
  | 'links'
  /** Interactive lessons and their progress. */
  | 'lessons'
  /** Blocks embedded on notebook pages. */
  | 'embeds'
  | 'settings';

type DataState = {
  versions: Record<Table, number>;
  invalidate: (...tables: Table[]) => void;
};

const zero = (): Record<Table, number> => ({
  courses: 0,
  meetings: 0,
  topics: 0,
  assignments: 0,
  exams: 0,
  semesters: 0,
  sessions: 0,
  notebooks: 0,
  documents: 0,
  flashcards: 0,
  practice: 0,
  conversations: 0,
  events: 0,
  progress: 0,
  recall: 0,
  knowledge: 0,
  formulas: 0,
  studio: 0,
  portfolio: 0,
  challenges: 0,
  workspaces: 0,
  observations: 0,
  snippets: 0,
  sources: 0,
  jobs: 0,
  suggestions: 0,
  links: 0,
  lessons: 0,
  embeds: 0,
  settings: 0,
});

export const useDataStore = create<DataState>((set) => ({
  versions: zero(),
  invalidate: (...tables) =>
    set((s) => {
      const versions = { ...s.versions };
      for (const t of tables) versions[t] += 1;
      return { versions };
    }),
}));

/** Runs a write and invalidates the given tables afterwards (even on partial failure). */
export async function mutate<T>(tables: Table[], write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } finally {
    useDataStore.getState().invalidate(...tables);
  }
}

/** Every course-related table, for writes that ripple (e.g. course deletion). */
export const ALL_TABLES: Table[] = Object.keys(zero()) as Table[];
