import { observationsRepo } from '@/database/repositories/observations';
import type { SqlDatabase } from '@/database/types';

import { loadPreferences, personalisationBlock } from './preferences';

/** The personalisation block for a tutor request, or null. Never blocks a request on failure. */
export async function loadPersonalisation(
  db: SqlDatabase,
  courseId: string | null,
): Promise<string | null> {
  try {
    const [prefs, observations] = await Promise.all([
      loadPreferences(db),
      observationsRepo.list(db),
    ]);
    return personalisationBlock(prefs, observations, courseId);
  } catch {
    return null;
  }
}
