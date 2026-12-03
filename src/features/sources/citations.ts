/**
 * Numbered citations. Material sent with a request is grouped by page and
 * numbered [1], [2], ...; the answer cites those numbers, and each number
 * maps back to a real document or notebook page that the app can open.
 */

export type SourceKind = 'document' | 'notebook';
/** own: the student's notes · course: imported material · ai: an AI reading of handwriting. */
export type Reliability = 'own' | 'course' | 'ai';

export type SourceRef = {
  n: number;
  kind: SourceKind;
  refId: string;
  title: string;
  /** 0-based page index (PDF page, or notebook page position). */
  pageIndex: number;
  /** Notebook page id, when known. */
  pageId: string | null;
  /** Where the text came from: 'pdf-text', 'typed-notes', 'ai-transcript', 'page-image', 'selection-image'. */
  origin: string;
  reliability: Reliability;
};

export type Passage = { heading: string | null; text: string };
export type ContextGroup = { ref: SourceRef; passages: Passage[] };

const ORIGIN_LABELS: Record<string, string> = {
  'pdf-text': 'PDF text',
  'typed-notes': 'typed notes',
  'ai-transcript': 'AI reading of handwriting',
  'page-image': 'page image',
  'selection-image': 'selected region',
  'scanned-page': 'scanned page image',
};

export function originLabel(origin: string): string {
  return ORIGIN_LABELS[origin] ?? origin;
}

const clean = (title: string) => title.replace(/[[\]\n]/g, ' ').trim() || 'Untitled';

/** "[3] Signals and systems, page 12 (PDF text)" */
export function refHeader(ref: SourceRef): string {
  const reliability = ref.reliability === 'ai' ? ', may contain reading errors' : '';
  return `[${ref.n}] ${clean(ref.title)}, ${ref.kind === 'notebook' ? 'notebook ' : ''}page ${ref.pageIndex + 1} (${originLabel(ref.origin)}${reliability})`;
}

/** Short label for a citation chip: "Signals, p. 12". */
export function refLabel(ref: Pick<SourceRef, 'title' | 'pageIndex'>, maxTitle = 28): string {
  const t = clean(ref.title);
  return `${t.length > maxTitle ? `${t.slice(0, maxTitle - 1)}…` : t}, p. ${ref.pageIndex + 1}`;
}

/** The text block of numbered material, wrapped so the model reads it as data. */
export function buildContextText(groups: readonly ContextGroup[]): string {
  if (!groups.length) return '';
  const blocks = groups.map((g) => {
    const body = g.passages
      .map((p) => (p.heading && !p.text.startsWith(p.heading) ? `(${p.heading}) ${p.text}` : p.text))
      .join('\n…\n');
    return `${refHeader(g.ref)}\n${body}`;
  });
  return `<material>\n${blocks.join('\n\n')}\n</material>`;
}

/** Every citation number in an answer: [2], [1, 3], [2-4], [1][5]. Markdown links like [x](url) are not citations. */
export function extractCitationNumbers(text: string): number[] {
  const out = new Set<number>();
  const re = /\[(\d{1,3}(?:\s*(?:,|–|-|—)\s*\d{1,3})*)\](?!\()/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    for (const part of m[1]!.split(',')) {
      const range = part.split(/[–—-]/).map((s) => Number.parseInt(s.trim(), 10));
      const [a, b] = [range[0]!, range[range.length - 1]!];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      if (hi - lo > 20) continue;
      for (let n = lo; n <= hi; n++) out.add(n);
    }
  }
  return [...out].sort((x, y) => x - y);
}

export type CitationMap = {
  /** Sources the answer cites, in number order. */
  cited: SourceRef[];
  /** Sources that were sent but not cited. */
  uncited: SourceRef[];
  /** Numbers the answer cites that were never sent (shown as a warning, never as links). */
  unknown: number[];
};

export function mapCitations(answer: string, refs: readonly SourceRef[]): CitationMap {
  const numbers = extractCitationNumbers(answer);
  const byN = new Map(refs.map((r) => [r.n, r]));
  const cited = numbers.map((n) => byN.get(n)).filter((r): r is SourceRef => !!r);
  const citedSet = new Set(cited.map((r) => r.n));
  return {
    cited,
    uncited: refs.filter((r) => !citedSet.has(r.n)),
    unknown: numbers.filter((n) => !byN.has(n)),
  };
}

/** Where a citation opens: the document or notebook at that page. */
export function citationTarget(ref: Pick<SourceRef, 'kind' | 'refId' | 'pageIndex'>): { pathname: '/document/[id]' | '/notebook/[id]'; params: { id: string; page: string } } {
  return {
    pathname: ref.kind === 'document' ? '/document/[id]' : '/notebook/[id]',
    params: { id: ref.refId, page: String(Math.max(0, ref.pageIndex)) },
  };
}

/** Parses stored refs defensively (they come from the database). */
export function parseRefs(json: string | null | undefined): SourceRef[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter(
      (r): r is SourceRef =>
        !!r &&
        typeof r === 'object' &&
        typeof (r as SourceRef).n === 'number' &&
        ((r as SourceRef).kind === 'document' || (r as SourceRef).kind === 'notebook') &&
        typeof (r as SourceRef).refId === 'string' &&
        typeof (r as SourceRef).pageIndex === 'number',
    );
  } catch {
    return [];
  }
}
