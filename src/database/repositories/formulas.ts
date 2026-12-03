import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';
import { toLikePattern } from './search';

export const FORMULA_KINDS = ['formula', 'theorem', 'law', 'definition'] as const;
export type FormulaKind = (typeof FORMULA_KINDS)[number];

export const FORMULA_KIND_LABELS: Record<FormulaKind, string> = {
  formula: 'Formula',
  theorem: 'Theorem',
  law: 'Law',
  definition: 'Definition',
};

export type FormulaVariable = { symbol: string; meaning: string; unit: string };

export type Formula = {
  id: string;
  kind: FormulaKind;
  name: string;
  /** TeX, without surrounding dollar signs. */
  expression: string;
  purpose: string;
  variables: FormulaVariable[];
  /** Assumptions and the conditions under which it holds. */
  assumptions: string;
  derivation: string;
  example: string;
  mistakes: string;
  sources: string[];
  related: string[];
  domain: string;
  courseId: string | null;
  conceptId: string | null;
  origin: 'user' | 'starter';
  starterKey: string | null;
  favourite: boolean;
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
};

export type FormulaInput = Pick<
  Formula,
  'kind' | 'name' | 'expression' | 'purpose' | 'variables' | 'assumptions' | 'derivation' | 'example' | 'mistakes' | 'sources' | 'domain' | 'courseId' | 'conceptId'
> & { related?: string[] };

type Row = {
  id: string;
  kind: string;
  name: string;
  expression: string;
  purpose: string;
  variables: string;
  assumptions: string;
  derivation: string;
  example: string;
  mistakes: string;
  sources: string;
  related: string;
  domain: string;
  course_id: string | null;
  concept_id: string | null;
  origin: string;
  starter_key: string | null;
  favourite: number;
  created_at: number;
  updated_at: number;
  c_name: string | null;
  c_color: string | null;
};

function parseList<T>(raw: string, valid: (v: unknown) => v is T): T[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter(valid) : [];
  } catch {
    return [];
  }
}
const isString = (v: unknown): v is string => typeof v === 'string';
const isVariable = (v: unknown): v is FormulaVariable =>
  !!v && typeof v === 'object' && typeof (v as FormulaVariable).symbol === 'string' && typeof (v as FormulaVariable).meaning === 'string';

const map = (r: Row): Formula => ({
  id: r.id,
  kind: (FORMULA_KINDS as readonly string[]).includes(r.kind) ? (r.kind as FormulaKind) : 'formula',
  name: r.name,
  expression: r.expression,
  purpose: r.purpose,
  variables: parseList(r.variables, isVariable).map((v) => ({ symbol: v.symbol, meaning: v.meaning, unit: typeof v.unit === 'string' ? v.unit : '' })),
  assumptions: r.assumptions,
  derivation: r.derivation,
  example: r.example,
  mistakes: r.mistakes,
  sources: parseList(r.sources, isString),
  related: parseList(r.related, isString),
  domain: r.domain,
  courseId: r.course_id,
  conceptId: r.concept_id,
  origin: r.origin === 'starter' ? 'starter' : 'user',
  starterKey: r.starter_key,
  favourite: r.favourite === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  courseName: r.c_name,
  courseColor: r.c_color,
});

const SELECT = `SELECT f.*, c.name AS c_name, c.color AS c_color FROM formulas f LEFT JOIN courses c ON c.id = f.course_id`;

export function validateFormula(input: Pick<FormulaInput, 'name' | 'expression' | 'purpose' | 'kind'>): string | null {
  if (!input.name.trim()) return 'Give it a name';
  if (!(FORMULA_KINDS as readonly string[]).includes(input.kind)) return 'Unknown kind';
  if (!input.expression.trim() && !input.purpose.trim()) return 'Add the formula or a statement of what it says';
  return null;
}

function clean(input: FormulaInput) {
  return {
    ...input,
    name: input.name.trim(),
    expression: input.expression.trim(),
    purpose: input.purpose.trim(),
    variables: input.variables
      .map((v) => ({ symbol: v.symbol.trim(), meaning: v.meaning.trim(), unit: v.unit.trim() }))
      .filter((v) => v.symbol || v.meaning),
    assumptions: input.assumptions.trim(),
    derivation: input.derivation.trim(),
    example: input.example.trim(),
    mistakes: input.mistakes.trim(),
    sources: input.sources.map((s) => s.trim()).filter(Boolean),
    domain: input.domain.trim(),
  };
}

export type FormulaFilter = { query?: string; courseId?: string | null; kind?: FormulaKind | null; favourites?: boolean };

export const formulasRepo = {
  async list(db: SqlDatabase, filter: FormulaFilter = {}): Promise<Formula[]> {
    const where: string[] = [];
    const params: (string | number)[] = [];
    const q = filter.query?.trim();
    if (q) {
      const p = toLikePattern(q);
      where.push(
        `(f.name LIKE ? ESCAPE '\\' OR f.expression LIKE ? ESCAPE '\\' OR f.purpose LIKE ? ESCAPE '\\' OR f.domain LIKE ? ESCAPE '\\' OR f.variables LIKE ? ESCAPE '\\')`,
      );
      params.push(p, p, p, p, p);
    }
    if (filter.courseId) {
      where.push('f.course_id = ?');
      params.push(filter.courseId);
    }
    if (filter.kind) {
      where.push('f.kind = ?');
      params.push(filter.kind);
    }
    if (filter.favourites) where.push('f.favourite = 1');
    const rows = await db.getAllAsync<Row>(
      `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY f.favourite DESC, f.domain COLLATE NOCASE, f.name COLLATE NOCASE`,
      params,
    );
    return rows.map(map);
  },

  async get(db: SqlDatabase, id: string): Promise<Formula | null> {
    const row = await db.getFirstAsync<Row>(`${SELECT} WHERE f.id = ?`, [id]);
    return row ? map(row) : null;
  },

  async create(db: SqlDatabase, raw: FormulaInput, now = Date.now(), extra: { origin?: 'user' | 'starter'; starterKey?: string } = {}): Promise<string> {
    const problem = validateFormula(raw);
    if (problem) throw new Error(problem);
    const input = clean(raw);
    const id = createId(now);
    await db.transaction(async () => {
      await db.runAsync(
        `INSERT INTO formulas (id, kind, name, expression, purpose, variables, assumptions, derivation, example, mistakes, sources, related,
           domain, course_id, concept_id, origin, starter_key, favourite, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, 0, ?, ?)`,
        [
          id,
          input.kind,
          input.name,
          input.expression,
          input.purpose,
          JSON.stringify(input.variables),
          input.assumptions,
          input.derivation,
          input.example,
          input.mistakes,
          JSON.stringify(input.sources),
          input.domain,
          input.courseId,
          input.conceptId,
          extra.origin ?? 'user',
          extra.starterKey ?? null,
          now,
          now,
        ],
      );
      if (raw.related) await setRelatedInTx(db, id, raw.related, now);
    });
    return id;
  },

  async update(db: SqlDatabase, id: string, raw: FormulaInput, now = Date.now()): Promise<void> {
    const problem = validateFormula(raw);
    if (problem) throw new Error(problem);
    const input = clean(raw);
    await db.transaction(async () => {
      await db.runAsync(
        `UPDATE formulas SET kind = ?, name = ?, expression = ?, purpose = ?, variables = ?, assumptions = ?, derivation = ?, example = ?,
           mistakes = ?, sources = ?, domain = ?, course_id = ?, concept_id = ?, updated_at = ? WHERE id = ?`,
        [
          input.kind,
          input.name,
          input.expression,
          input.purpose,
          JSON.stringify(input.variables),
          input.assumptions,
          input.derivation,
          input.example,
          input.mistakes,
          JSON.stringify(input.sources),
          input.domain,
          input.courseId,
          input.conceptId,
          now,
          id,
        ],
      );
      if (raw.related) await setRelatedInTx(db, id, raw.related, now);
    });
  },

  /** Replaces the related set and keeps the relation symmetric. */
  async setRelated(db: SqlDatabase, id: string, related: string[], now = Date.now()): Promise<void> {
    await db.transaction(() => setRelatedInTx(db, id, related, now));
  },

  async setFavourite(db: SqlDatabase, id: string, favourite: boolean): Promise<void> {
    await db.runAsync('UPDATE formulas SET favourite = ? WHERE id = ?', [favourite ? 1 : 0, id]);
  },

  async remove(db: SqlDatabase, id: string, now = Date.now()): Promise<void> {
    await db.transaction(async () => {
      const others = await db.getAllAsync<{ id: string; related: string }>("SELECT id, related FROM formulas WHERE related LIKE ?", [`%"${id}"%`]);
      for (const o of others) {
        const next = parseList(o.related, isString).filter((r) => r !== id);
        await db.runAsync('UPDATE formulas SET related = ?, updated_at = ? WHERE id = ?', [JSON.stringify(next), now, o.id]);
      }
      await db.runAsync('DELETE FROM formulas WHERE id = ?', [id]);
    });
  },

  async starterKeys(db: SqlDatabase): Promise<Set<string>> {
    const rows = await db.getAllAsync<{ starter_key: string }>('SELECT starter_key FROM formulas WHERE starter_key IS NOT NULL');
    return new Set(rows.map((r) => r.starter_key));
  },
};

async function setRelatedInTx(db: SqlDatabase, id: string, wanted: string[], now: number) {
  const unique = [...new Set(wanted.filter((r) => r && r !== id))];
  const existing = new Set(
    (await db.getAllAsync<{ id: string }>(`SELECT id FROM formulas WHERE id IN (${unique.map(() => '?').join(',') || "''"})`, unique)).map((r) => r.id),
  );
  const next = unique.filter((r) => existing.has(r));
  const before = await db.getFirstAsync<{ related: string }>('SELECT related FROM formulas WHERE id = ?', [id]);
  const previous = parseList(before?.related ?? '[]', isString);
  await db.runAsync('UPDATE formulas SET related = ?, updated_at = ? WHERE id = ?', [JSON.stringify(next), now, id]);

  const add = next.filter((r) => !previous.includes(r));
  const drop = previous.filter((r) => !next.includes(r));
  for (const other of [...add, ...drop]) {
    const row = await db.getFirstAsync<{ related: string }>('SELECT related FROM formulas WHERE id = ?', [other]);
    if (!row) continue;
    const list = parseList(row.related, isString).filter((r) => r !== id);
    if (add.includes(other)) list.push(id);
    await db.runAsync('UPDATE formulas SET related = ? WHERE id = ?', [JSON.stringify(list), other]);
  }
}
