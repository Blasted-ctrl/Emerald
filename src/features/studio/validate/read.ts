import {
  arr,
  citations,
  CITATIONS_SCHEMA,
  cleanText,
  isObject,
  list,
  nullableStr,
  obj,
  Problems,
  requiredText,
  str,
  textList,
  type CitableIndex,
  type Citation,
  type Validated,
} from './common';

/**
 * Revision outputs: study guide, formula sheet, glossary, FAQ, mind map and
 * comparison. Text fields are Markdown with LaTeX and are rendered by the
 * app's RichText renderer (no HTML, nothing executed).
 */

export type Ctx = { index: CitableIndex };

// ---- Study guide -------------------------------------------------------------------------

export type GuideContent = {
  title: string;
  overview: string;
  sections: { heading: string; body: string; citations: Citation[] }[];
  selfTest: { question: string; answer: string }[];
};

export const GUIDE_SCHEMA = obj({
  title: str,
  overview: str,
  sections: arr(obj({ heading: str, body: str, citations: CITATIONS_SCHEMA })),
  selfTest: arr(obj({ question: str, answer: str })),
});

export function validateGuide(input: unknown, ctx: Ctx): Validated<GuideContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The guide is not an object'] };
  const sections = list(input.sections, 16)
    .filter(isObject)
    .map((s) => ({ heading: cleanText(s.heading, 120), body: cleanText(s.body, 6000), citations: citations(p, s.citations, ctx.index) }))
    .filter((s) => s.heading && s.body);
  if (!sections.length) p.error('The guide has no sections');
  const selfTest = list(input.selfTest, 12)
    .filter(isObject)
    .map((q) => ({ question: cleanText(q.question, 600), answer: cleanText(q.answer, 2000) }))
    .filter((q) => q.question && q.answer);
  return p.result({ title: requiredText(p, input.title, 120, 'A title'), overview: cleanText(input.overview, 2000), sections, selfTest });
}

// ---- Formula sheet -----------------------------------------------------------------------

export type Formula = {
  name: string;
  /** LaTeX without delimiters. */
  latex: string;
  meaning: string;
  variables: { symbol: string; meaning: string; unit: string | null }[];
  conditions: string;
  citations: Citation[];
};

export type FormulaSheetContent = { title: string; sections: { heading: string; formulas: Formula[] }[] };

export const FORMULA_SHEET_SCHEMA = obj({
  title: str,
  sections: arr(
    obj({
      heading: str,
      formulas: arr(
        obj({
          name: str,
          latex: str,
          meaning: str,
          variables: arr(obj({ symbol: str, meaning: str, unit: nullableStr })),
          conditions: str,
          citations: CITATIONS_SCHEMA,
        }),
      ),
    }),
  ),
});

/** Removes $ or \( \) delimiters the model may add around a formula, and refuses obvious non-maths. */
export function cleanLatex(v: unknown): string {
  let s = cleanText(v, 600);
  s = s.replace(/^\$\$?|\$\$?$/g, '').replace(/^\\\(|\\\)$/g, '').replace(/^\\\[|\\\]$/g, '').trim();
  // The formula is shown inside $$ … $$: a stray $ or backtick would end the maths early.
  if (/[`$]/.test(s)) return '';
  return s;
}

export function validateFormulaSheet(input: unknown, ctx: Ctx): Validated<FormulaSheetContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The formula sheet is not an object'] };
  let dropped = 0;
  const sections = list(input.sections, 12)
    .filter(isObject)
    .map((s) => ({
      heading: cleanText(s.heading, 120),
      formulas: list(s.formulas, 24)
        .filter(isObject)
        .map((f) => {
          const latex = cleanLatex(f.latex);
          if (!latex) dropped++;
          return {
            name: cleanText(f.name, 120),
            latex,
            meaning: cleanText(f.meaning, 800),
            variables: list(f.variables, 16)
              .filter(isObject)
              .map((v) => ({ symbol: cleanLatex(v.symbol), meaning: cleanText(v.meaning, 200), unit: cleanText(v.unit, 40) || null }))
              .filter((v) => v.symbol && v.meaning),
            conditions: cleanText(f.conditions, 600),
            citations: citations(p, f.citations, ctx.index),
          };
        })
        .filter((f) => f.name && f.latex),
    }))
    .filter((s) => s.heading && s.formulas.length);
  if (dropped) p.warn(`${dropped} formula${dropped === 1 ? ' was' : 's were'} not valid LaTeX and left out.`);
  if (!sections.length) p.error('The formula sheet has no formulas');
  return p.result({ title: requiredText(p, input.title, 120, 'A title'), sections });
}

// ---- Glossary ----------------------------------------------------------------------------

export type GlossaryContent = {
  title: string;
  terms: { term: string; definition: string; example: string; related: string[]; citations: Citation[] }[];
};

export const GLOSSARY_SCHEMA = obj({
  title: str,
  terms: arr(obj({ term: str, definition: str, example: str, related: arr(str), citations: CITATIONS_SCHEMA })),
});

export function validateGlossary(input: unknown, ctx: Ctx): Validated<GlossaryContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The glossary is not an object'] };
  const seen = new Set<string>();
  const terms = list(input.terms, 80)
    .filter(isObject)
    .map((t) => ({
      term: cleanText(t.term, 100),
      definition: cleanText(t.definition, 1200),
      example: cleanText(t.example, 600),
      related: textList(t.related, 6, 100),
      citations: citations(p, t.citations, ctx.index),
    }))
    .filter((t) => {
      const key = t.term.toLowerCase();
      if (!t.term || !t.definition || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.term.localeCompare(b.term, undefined, { sensitivity: 'base' }));
  if (!terms.length) p.error('The glossary has no terms');
  return p.result({ title: requiredText(p, input.title, 120, 'A title'), terms });
}

// ---- FAQ ---------------------------------------------------------------------------------

export type FaqContent = { title: string; items: { question: string; answer: string; citations: Citation[] }[] };

export const FAQ_SCHEMA = obj({ title: str, items: arr(obj({ question: str, answer: str, citations: CITATIONS_SCHEMA })) });

export function validateFaq(input: unknown, ctx: Ctx): Validated<FaqContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The FAQ is not an object'] };
  const items = list(input.items, 30)
    .filter(isObject)
    .map((q) => ({ question: cleanText(q.question, 400), answer: cleanText(q.answer, 3000), citations: citations(p, q.citations, ctx.index) }))
    .filter((q) => q.question && q.answer);
  if (!items.length) p.error('The FAQ has no questions');
  return p.result({ title: requiredText(p, input.title, 120, 'A title'), items });
}

// ---- Mind map ----------------------------------------------------------------------------

export type MindNode = { id: string; label: string; note: string; children: MindNode[] };
export type MindMapContent = { title: string; root: MindNode };

export const MIND_MAP_LIMITS = { nodes: 60, depth: 4, label: 60, note: 300 } as const;

/** Flat nodes with parent ids: simpler for every provider than a recursive schema. */
export const MIND_MAP_SCHEMA = obj({
  title: str,
  nodes: arr(obj({ id: str, label: str, parentId: nullableStr, note: str })),
});

/**
 * Turns the flat node list into a tree: exactly one root, every parent must
 * exist, no cycles (a node whose parent chain loops is dropped), depth and
 * size capped. Children keep the order they were given in.
 */
export function validateMindMap(input: unknown): Validated<MindMapContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The mind map is not an object'] };
  type Flat = { id: string; label: string; parentId: string | null; note: string };
  const flat: Flat[] = [];
  const ids = new Set<string>();
  for (const raw of list(input.nodes, MIND_MAP_LIMITS.nodes * 2)) {
    if (!isObject(raw)) continue;
    const id = cleanText(raw.id, 40);
    const label = cleanText(raw.label, MIND_MAP_LIMITS.label);
    if (!id || !label || ids.has(id)) continue;
    ids.add(id);
    flat.push({ id, label, parentId: cleanText(raw.parentId, 40) || null, note: cleanText(raw.note, MIND_MAP_LIMITS.note) });
  }
  const roots = flat.filter((n) => !n.parentId || !ids.has(n.parentId) || n.parentId === n.id);
  const root = roots.find((n) => !n.parentId) ?? roots[0];
  if (!root) return { ok: false, errors: ['The mind map has no root'] };
  if (roots.length > 1) p.warn('Nodes without a valid parent were attached to the centre.');

  const children = new Map<string, Flat[]>();
  for (const n of flat) {
    if (n === root) continue;
    const parent = n.parentId && ids.has(n.parentId) && n.parentId !== n.id ? n.parentId : root.id;
    const listFor = children.get(parent) ?? [];
    listFor.push(n);
    children.set(parent, listFor);
  }
  let count = 0;
  let cut = false;
  const visited = new Set<string>();
  const build = (n: Flat, depth: number): MindNode => {
    visited.add(n.id);
    count++;
    const kids: MindNode[] = [];
    for (const c of children.get(n.id) ?? []) {
      if (visited.has(c.id)) continue;
      if (depth + 1 > MIND_MAP_LIMITS.depth || count >= MIND_MAP_LIMITS.nodes) {
        cut = true;
        continue;
      }
      kids.push(build(c, depth + 1));
    }
    return { id: n.id, label: n.label, note: n.note, children: kids };
  };
  const tree = build(root, 0);
  if (cut) p.warn(`The map was trimmed to ${MIND_MAP_LIMITS.nodes} ideas and ${MIND_MAP_LIMITS.depth} levels.`);
  const unreachable = flat.length - visited.size;
  if (unreachable > 0 && !cut) p.warn('Some ideas formed a loop and were left out.');
  if (!tree.children.length) p.error('The mind map has only one idea');
  return p.result({ title: requiredText(p, input.title, 120, 'A title'), root: tree });
}

// ---- Comparison --------------------------------------------------------------------------

export type ComparisonContent = {
  title: string;
  items: string[];
  rows: { aspect: string; cells: string[] }[];
  summary: string;
  citations: Citation[];
};

export const COMPARISON_SCHEMA = obj({
  title: str,
  items: arr(str),
  rows: arr(obj({ aspect: str, cells: arr(str) })),
  summary: str,
  citations: CITATIONS_SCHEMA,
});

export function validateComparison(input: unknown, ctx: Ctx): Validated<ComparisonContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The comparison is not an object'] };
  const items = textList(input.items, 5, 80);
  if (items.length < 2) p.error('A comparison needs at least two items');
  let ragged = 0;
  const rows = list(input.rows, 20)
    .filter(isObject)
    .map((r) => {
      const cells = list(r.cells, items.length).map((c) => cleanText(c, 600));
      if (cells.length !== items.length) ragged++;
      while (cells.length < items.length) cells.push('');
      return { aspect: cleanText(r.aspect, 80), cells };
    })
    .filter((r) => r.aspect && r.cells.some(Boolean));
  if (ragged) p.warn('Some rows did not have a cell for every item; the gaps are left blank.');
  if (!rows.length) p.error('The comparison has no rows');
  return p.result({ title: requiredText(p, input.title, 120, 'A title'), items, rows, summary: cleanText(input.summary, 2000), citations: citations(p, input.citations, ctx.index) });
}
