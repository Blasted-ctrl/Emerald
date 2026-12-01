import type { ID, Semester } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

type SemesterRow = {
  id: string;
  name: string;
  start_date: number | null;
  end_date: number | null;
  created_at: number;
  updated_at: number;
};

const mapSemester = (r: SemesterRow): Semester => ({
  id: r.id,
  name: r.name,
  startDate: r.start_date,
  endDate: r.end_date,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const semestersRepo = {
  async list(db: SqlDatabase): Promise<Semester[]> {
    const rows = await db.getAllAsync<SemesterRow>(
      'SELECT * FROM semesters ORDER BY start_date IS NULL, start_date DESC, created_at DESC',
    );
    return rows.map(mapSemester);
  },

  async create(db: SqlDatabase, name: string, now = Date.now()): Promise<Semester> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Give the semester a name');
    const existing = await db.getFirstAsync<SemesterRow>(
      'SELECT * FROM semesters WHERE name = ? COLLATE NOCASE',
      [trimmed],
    );
    if (existing) return mapSemester(existing);
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO semesters (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [id, trimmed, now, now],
    );
    return { id, name: trimmed, startDate: null, endDate: null, createdAt: now, updatedAt: now };
  },

  async rename(db: SqlDatabase, id: ID, name: string, now = Date.now()): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Give the semester a name');
    await db.runAsync('UPDATE semesters SET name = ?, updated_at = ? WHERE id = ?', [
      trimmed,
      now,
      id,
    ]);
  },

  /** Courses in a deleted semester keep existing, without a semester. */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM semesters WHERE id = ?', [id]);
  },
};
