/**
 * Finds which known concepts a piece of text mentions, by name. Matching is
 * whole-word and case-insensitive, allows a plural ending, and lets a longer
 * name claim its words first, so "Taylor series" is not also counted as
 * "series". Names shorter than three characters are ignored.
 */

export type NamedConcept = { id: string; name: string };

/** Letters and digits, including accented Latin; written out because Hermes lacks lookbehind and \p{} escapes. */
const WORD = 'A-Za-z0-9\u00C0-\u024F';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const MIN_NAME_LENGTH = 3;

export function matchConcepts(
  text: string,
  concepts: readonly NamedConcept[],
): Map<string, number> {
  const hits = new Map<string, number>();
  if (!text.trim()) return hits;
  const taken: boolean[] = new Array<boolean>(text.length).fill(false);
  const sorted = concepts
    .filter((c) => c.name.trim().length >= MIN_NAME_LENGTH)
    .sort((a, b) => b.name.trim().length - a.name.trim().length);
  for (const c of sorted) {
    const words = c.name.trim().split(/\s+/).map(escape).join('\\s+');
    const re = new RegExp(`(^|[^${WORD}])(${words}(?:s|es)?)(?=$|[^${WORD}])`, 'gi');
    let n = 0;
    for (const m of text.matchAll(re)) {
      const start = (m.index ?? 0) + m[1]!.length;
      const end = start + m[2]!.length;
      let free = true;
      for (let i = start; i < end; i++) if (taken[i]) free = false;
      if (!free) continue;
      for (let i = start; i < end; i++) taken[i] = true;
      n++;
    }
    if (n) hits.set(c.id, n);
  }
  return hits;
}

/** Concept ids ranked: explicit links first, then by mentions, then by name. */
export function rankConcepts(
  explicit: readonly string[],
  hits: ReadonlyMap<string, number>,
  names: ReadonlyMap<string, string>,
  limit: number,
): string[] {
  const seen = new Set(explicit);
  const mentioned = [...hits.entries()]
    .filter(([id]) => !seen.has(id))
    .sort((a, b) => b[1] - a[1] || (names.get(a[0]) ?? '').localeCompare(names.get(b[0]) ?? ''))
    .map(([id]) => id);
  return [...explicit, ...mentioned].slice(0, limit);
}
