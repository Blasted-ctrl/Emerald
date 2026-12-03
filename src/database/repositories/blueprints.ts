import { cleanSpec, parseSpec, validateBlueprint, type Blueprint, type BlueprintSpec } from '@/features/practice/blueprint';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/** Editable assessment blueprints. Rules live in features/practice/blueprint. */

type Row = {
  id: string;
  course_id: string | null;
  name: string;
  description: string;
  spec: string;
  created_at: number;
  updated_at: number;
};

export type BlueprintInput = { name: string; description: string; courseId: ID | null; spec: BlueprintSpec };

export type BlueprintListItem = Blueprint & { courseName: string | null };

function map(r: Row & { course_name?: string | null }): BlueprintListItem | null {
  const spec = parseSpec(r.spec);
  if (!spec) return null;
  return {
    id: r.id,
    courseId: r.course_id,
    name: r.name,
    description: r.description,
    spec,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    courseName: r.course_name ?? null,
  };
}

function check(input: BlueprintInput): BlueprintSpec {
  const spec = cleanSpec(input.spec);
  const problem = validateBlueprint({ name: input.name, description: input.description, spec });
  if (problem) throw new Error(problem);
  return spec;
}

export const blueprintsRepo = {
  async list(db: SqlDatabase): Promise<BlueprintListItem[]> {
    const rows = await db.getAllAsync<Row & { course_name: string | null }>(
      `SELECT b.*, c.name AS course_name FROM assessment_blueprints b LEFT JOIN courses c ON c.id = b.course_id
       ORDER BY b.updated_at DESC, b.id`,
    );
    return rows.map(map).filter((b): b is BlueprintListItem => !!b);
  },

  async get(db: SqlDatabase, id: ID): Promise<BlueprintListItem | null> {
    const row = await db.getFirstAsync<Row & { course_name: string | null }>(
      'SELECT b.*, c.name AS course_name FROM assessment_blueprints b LEFT JOIN courses c ON c.id = b.course_id WHERE b.id = ?',
      [id],
    );
    return row ? map(row) : null;
  },

  async create(db: SqlDatabase, input: BlueprintInput, now = Date.now()): Promise<ID> {
    const spec = check(input);
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO assessment_blueprints (id, course_id, name, description, spec, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, input.courseId, input.name.trim(), input.description.trim(), JSON.stringify(spec), now, now],
    );
    return id;
  },

  async update(db: SqlDatabase, id: ID, input: BlueprintInput, now = Date.now()): Promise<void> {
    const spec = check(input);
    const r = await db.runAsync('UPDATE assessment_blueprints SET course_id = ?, name = ?, description = ?, spec = ?, updated_at = ? WHERE id = ?', [
      input.courseId,
      input.name.trim(),
      input.description.trim(),
      JSON.stringify(spec),
      now,
      id,
    ]);
    if (r.changes === 0) throw new Error('This blueprint no longer exists');
  },

  /** Exams built from it keep their own snapshot. */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM assessment_blueprints WHERE id = ?', [id]);
  },
};
