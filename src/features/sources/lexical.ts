/**
 * Query handling for lexical (keyword) retrieval: tokenising, the FTS5 query
 * string, and a BM25 scorer for the LIKE fallback used where the SQLite
 * build has no FTS5 (the web preview).
 */

const STOPWORDS = new Set(
  (
    'a an and are as at be but by can could did do does for from had has have how i if in into is it its ' +
    'me my no not of on or our so than that the their them then there these they this to too us was we ' +
    'were what when where which while who whom why will with would you your about explain does mean ' +
    'please tell show give find what whats'
  ).split(' '),
);

/** Letters (Latin, Greek, Cyrillic) and digits; everything else separates words. */
const WORD = /[A-Za-z0-9À-ɏͰ-ϿЀ-ӿ]+/g;

/** Lower-cased words of a text, in order (no stopword removal). */
export function words(text: string): string[] {
  return (text.toLowerCase().match(WORD) ?? []).filter(Boolean);
}

/** Distinct meaningful query terms, in order of appearance. */
export function queryTerms(query: string, max = 12): string[] {
  const out: string[] = [];
  for (const w of words(query)) {
    if (STOPWORDS.has(w)) continue;
    if (w.length < 2 && !/\d/.test(w)) continue;
    if (!out.includes(w)) out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * FTS5 MATCH expression: every term quoted (so operators and punctuation in
 * user text are literal), longer terms as prefixes, joined by OR so passages
 * matching more terms rank higher under bm25(). Empty when there are no terms.
 */
export function ftsQuery(terms: readonly string[]): string {
  return terms.map((t) => `"${t.replace(/"/g, '""')}"${t.length >= 4 ? '*' : ''}`).join(' OR ');
}

export type LexicalDoc = { id: string; text: string; heading?: string | null };

/**
 * Okapi BM25 over a candidate set (the LIKE fallback). `totalDocs` is the
 * size of the searched collection, so rare terms weigh more even though only
 * matching rows were loaded. Prefix matches count, like the FTS query.
 */
export function bm25Scores(docs: readonly LexicalDoc[], terms: readonly string[], totalDocs: number, k1 = 1.2, b = 0.75): Map<string, number> {
  const scores = new Map<string, number>();
  if (!docs.length || !terms.length) return scores;
  const tokenised = docs.map((d) => words(`${d.heading ?? ''} ${d.text}`));
  const avg = tokenised.reduce((s, t) => s + t.length, 0) / tokenised.length || 1;
  const matches = (word: string, term: string) => (term.length >= 4 ? word.startsWith(term) : word === term);
  const n = Math.max(totalDocs, docs.length);
  const df = terms.map((term) => tokenised.filter((toks) => toks.some((w) => matches(w, term))).length);
  docs.forEach((doc, i) => {
    const toks = tokenised[i]!;
    let score = 0;
    terms.forEach((term, j) => {
      const tf = toks.filter((w) => matches(w, term)).length;
      if (!tf) return;
      const idf = Math.log(1 + (n - df[j]! + 0.5) / (df[j]! + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * toks.length) / avg)));
    });
    if (score > 0) scores.set(doc.id, score);
  });
  return scores;
}
