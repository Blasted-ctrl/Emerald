import { create } from 'zustand';

/**
 * Change counter for the lab tables. Lab screens pass it to useQuery as a
 * dependency, so saved experiments and prediction stats refresh after a write
 * without touching the app-wide table list.
 */
export const useLabVersion = create<{ version: number; bump: () => void }>((set) => ({
  version: 0,
  bump: () => set((s) => ({ version: s.version + 1 })),
}));

export async function labMutate<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } finally {
    useLabVersion.getState().bump();
  }
}
