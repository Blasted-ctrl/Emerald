import { formulasRepo } from '@/database/repositories/formulas';
import type { SqlDatabase } from '@/database/types';

import { STARTER_FORMULAS } from './starter';

/**
 * Adds the starter entries that are not in the library yet and links them to
 * each other. Entries the student deleted come back only if asked again;
 * entries the student edited are left alone. Returns how many were added.
 */
export async function installStarterFormulas(db: SqlDatabase, now = Date.now()): Promise<number> {
  const have = await formulasRepo.starterKeys(db);
  const missing = STARTER_FORMULAS.filter((s) => !have.has(s.key));
  for (const [i, s] of missing.entries()) {
    const { key, related: _related, ...input } = s;
    await formulasRepo.create(db, { ...input, courseId: null, conceptId: null, sources: [] }, now + i, { origin: 'starter', starterKey: key });
  }
  if (!missing.length) return 0;
  const rows = await db.getAllAsync<{ id: string; starter_key: string }>('SELECT id, starter_key FROM formulas WHERE starter_key IS NOT NULL');
  const idOf = new Map(rows.map((r) => [r.starter_key, r.id]));
  for (const s of missing) {
    const id = idOf.get(s.key);
    if (!id) continue;
    const current = (await formulasRepo.get(db, id))?.related ?? [];
    const wanted = s.related.map((k) => idOf.get(k)).filter((x): x is string => !!x);
    await formulasRepo.setRelated(db, id, [...new Set([...current, ...wanted])], now);
  }
  return missing.length;
}
