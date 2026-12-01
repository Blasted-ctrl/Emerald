/**
 * Parses a page selection typed by the user, like "1-3, 7, 10–12", into
 * sorted 0-based page indexes within `pageCount`. Returns null when the text
 * cannot be understood, so the field can show an error.
 */
export function parsePageRanges(input: string, pageCount: number): number[] | null {
  const text = input.trim();
  if (!text) return [];
  const out = new Set<number>();
  for (const raw of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(raw);
    if (!m) return null;
    let a = Number(m[1]);
    let b = m[2] ? Number(m[2]) : a;
    if (a > b) [a, b] = [b, a];
    if (a < 1 || b > pageCount) return null;
    for (let p = a; p <= b; p++) out.add(p - 1);
  }
  return [...out].sort((x, y) => x - y);
}

/** The inverse of parsePageRanges: 0-based indexes to "1-3, 7". */
export function formatPageRanges(indexes: readonly number[]): string {
  const sorted = [...new Set(indexes)].sort((a, b) => a - b).map((i) => i + 1);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    parts.push(i === j ? String(sorted[i]) : `${sorted[i]}-${sorted[j]}`);
    i = j + 1;
  }
  return parts.join(', ');
}
