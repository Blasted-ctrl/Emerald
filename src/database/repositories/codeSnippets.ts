import { isCodeLanguage, type CodeLanguage } from '@/features/code/languages';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * Code Lab snippets. A snippet is plain text plus its language; it is never
 * executed by the database layer or anywhere outside the sandbox.
 */

export type SnippetOrigin = 'user' | 'imported';

export type CodeSnippet = {
  id: ID;
  title: string;
  language: CodeLanguage;
  code: string;
  courseId: ID | null;
  conceptId: ID | null;
  origin: SnippetOrigin;
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
  conceptName: string | null;
};

export type SnippetInput = {
  title: string;
  language: CodeLanguage;
  code: string;
  courseId: ID | null;
  conceptId: ID | null;
  origin?: SnippetOrigin;
};

export const MAX_SNIPPET_TITLE = 120;
/** Generous for study code, small enough to keep the editor responsive. */
export const MAX_SNIPPET_CHARS = 100_000;

type Row = {
  id: string;
  title: string;
  language: string;
  code: string;
  course_id: string | null;
  concept_id: string | null;
  origin: string;
  created_at: number;
  updated_at: number;
  c_name: string | null;
  c_color: string | null;
  k_name: string | null;
};

const SELECT = `SELECT s.*, c.name AS c_name, c.color AS c_color, k.name AS k_name
  FROM code_snippets s
  LEFT JOIN courses c ON c.id = s.course_id
  LEFT JOIN concepts k ON k.id = s.concept_id`;

function map(r: Row): CodeSnippet {
  return {
    id: r.id,
    title: r.title,
    // An unknown language from a newer build opens as JavaScript text; it is only ever edited, never run implicitly.
    language: isCodeLanguage(r.language) ? r.language : 'javascript',
    code: r.code,
    courseId: r.course_id,
    conceptId: r.concept_id,
    origin: r.origin === 'imported' ? 'imported' : 'user',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    courseName: r.c_name,
    courseColor: r.c_color,
    conceptName: r.k_name,
  };
}

/** Returns a message for the first problem, or null when the input can be saved. */
export function validateSnippet(input: SnippetInput): string | null {
  if (!input.title.trim()) return 'Give the snippet a name';
  if (!isCodeLanguage(input.language)) return 'Unknown language';
  if (input.code.length > MAX_SNIPPET_CHARS)
    return `Snippets are limited to ${MAX_SNIPPET_CHARS.toLocaleString('en')} characters`;
  return null;
}

function clean(input: SnippetInput): SnippetInput {
  const problem = validateSnippet(input);
  if (problem) throw new Error(problem);
  return { ...input, title: input.title.trim().replace(/\s+/g, ' ').slice(0, MAX_SNIPPET_TITLE) };
}

export const codeSnippetsRepo = {
  /** Newest first. `courseId: null` lists snippets without a course; omit it for all. */
  async list(
    db: SqlDatabase,
    filter: { courseId?: ID | null; conceptId?: ID } = {},
  ): Promise<CodeSnippet[]> {
    const where: string[] = [];
    const params: string[] = [];
    if (filter.courseId === null) where.push('s.course_id IS NULL');
    else if (filter.courseId !== undefined) {
      where.push('s.course_id = ?');
      params.push(filter.courseId);
    }
    if (filter.conceptId) {
      where.push('s.concept_id = ?');
      params.push(filter.conceptId);
    }
    const rows = await db.getAllAsync<Row>(
      `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.updated_at DESC`,
      params,
    );
    return rows.map(map);
  },

  async get(db: SqlDatabase, id: ID): Promise<CodeSnippet | null> {
    const r = await db.getFirstAsync<Row>(`${SELECT} WHERE s.id = ?`, [id]);
    return r ? map(r) : null;
  },

  async create(db: SqlDatabase, raw: SnippetInput, now = Date.now()): Promise<ID> {
    const input = clean(raw);
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO code_snippets (id, title, language, code, course_id, concept_id, origin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        id,
        input.title,
        input.language,
        input.code,
        input.courseId,
        input.conceptId,
        input.origin ?? 'user',
        now,
        now,
      ],
    );
    return id;
  },

  /** Overwrites title, language, code, course and concept. The origin stays as first saved. */
  async update(db: SqlDatabase, id: ID, raw: SnippetInput, now = Date.now()): Promise<void> {
    const input = clean(raw);
    const r = await db.runAsync(
      'UPDATE code_snippets SET title = ?, language = ?, code = ?, course_id = ?, concept_id = ?, updated_at = ? WHERE id = ?',
      [input.title, input.language, input.code, input.courseId, input.conceptId, now, id],
    );
    if (r.changes === 0) throw new Error('That snippet no longer exists');
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM code_snippets WHERE id = ?', [id]);
  },
};
