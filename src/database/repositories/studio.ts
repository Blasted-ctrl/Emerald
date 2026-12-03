import type { StudioSource } from '@/features/studio/cache';
import { isStudioKind, type StudioKind } from '@/features/studio/kinds';
import { normalizeSettings, type StudioSettings } from '@/features/studio/settings';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * Stored Studio outputs. This file only stores: content is validated by
 * features/studio before it is written and again after it is read.
 */

export type StudioSummary = {
  id: ID;
  kind: StudioKind;
  title: string;
  courseId: ID | null;
  conceptId: ID | null;
  topic: string;
  settings: StudioSettings;
  sources: StudioSource[];
  inputsHash: string;
  promptVersion: string;
  schemaVersion: number;
  model: string | null;
  generatedAt: number;
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
};

export type StudioRecord = StudioSummary & {
  /** Validated content as stored (JSON in the model's shape). */
  contentJson: string;
  warnings: string[];
  /** The learner's progress, as stored (parsed by the feature that owns it). */
  state: unknown;
  /** Whether the last regeneration can be undone. */
  hasPrevious: boolean;
};

export type StudioQuestion = {
  id: ID;
  artifactId: ID;
  chapter: number;
  segment: number;
  question: string;
  answer: string;
  status: 'streaming' | 'complete' | 'error';
  model: string | null;
  createdAt: number;
};

export type NewArtifact = {
  kind: StudioKind;
  title: string;
  courseId: ID | null;
  conceptId: ID | null;
  topic: string;
  settings: StudioSettings;
  sources: StudioSource[];
  inputsHash: string;
  promptVersion: string;
  schemaVersion: number;
  contentJson: string;
  warnings: string[];
  model: string | null;
};

type Row = {
  id: string;
  kind: string;
  title: string;
  course_id: string | null;
  concept_id: string | null;
  topic: string;
  settings: string;
  sources: string;
  inputs_hash: string;
  prompt_version: string;
  schema_version: number;
  model: string | null;
  generated_at: number;
  created_at: number;
  updated_at: number;
  course_name: string | null;
  course_color: string | null;
  content?: string;
  warnings?: string;
  state?: string;
  has_previous?: number;
};

type Previous = { contentJson: string; warnings: string[]; model: string | null; inputsHash: string; promptVersion: string; schemaVersion: number; title: string; generatedAt: number };

function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function parseSources(text: string): StudioSource[] {
  const raw = parseJson<unknown[]>(text, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((s): s is StudioSource => {
    const v = s as Partial<StudioSource> | null;
    if (!v || typeof v !== 'object' || typeof v.title !== 'string') return false;
    if (v.kind === 'document') return typeof v.documentId === 'string' && Array.isArray(v.pages);
    if (v.kind === 'notebook') return typeof v.notebookId === 'string' && Array.isArray(v.pageIds) && Array.isArray(v.pageNumbers);
    return false;
  });
}

const mapSummary = (r: Row): StudioSummary | null => {
  if (!isStudioKind(r.kind)) return null;
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    courseId: r.course_id,
    conceptId: r.concept_id,
    topic: r.topic,
    settings: normalizeSettings(parseJson(r.settings, {})),
    sources: parseSources(r.sources),
    inputsHash: r.inputs_hash,
    promptVersion: r.prompt_version,
    schemaVersion: r.schema_version,
    model: r.model,
    generatedAt: r.generated_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    courseName: r.course_name,
    courseColor: r.course_color,
  };
};

const SUMMARY_COLUMNS = `a.id, a.kind, a.title, a.course_id, a.concept_id, a.topic, a.settings, a.sources, a.inputs_hash,
  a.prompt_version, a.schema_version, a.model, a.generated_at, a.created_at, a.updated_at,
  c.name AS course_name, c.color AS course_color`;
const FROM = 'FROM studio_artifacts a LEFT JOIN courses c ON c.id = a.course_id';

const clampTitle = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 160) || 'Untitled';

export const studioRepo = {
  async list(db: SqlDatabase, opts: { kind?: StudioKind; courseId?: ID; query?: string; limit?: number } = {}): Promise<StudioSummary[]> {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.kind) {
      where.push('a.kind = ?');
      params.push(opts.kind);
    }
    if (opts.courseId) {
      where.push('a.course_id = ?');
      params.push(opts.courseId);
    }
    const q = opts.query?.trim();
    if (q) {
      // Title, topic and the generated text itself are searchable.
      where.push("(a.title LIKE ? ESCAPE '\\' OR a.topic LIKE ? ESCAPE '\\' OR a.content LIKE ? ESCAPE '\\')");
      const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      params.push(like, like, like);
    }
    params.push(opts.limit ?? 500);
    const rows = await db.getAllAsync<Row>(`SELECT ${SUMMARY_COLUMNS} ${FROM} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.updated_at DESC LIMIT ?`, params);
    return rows.map(mapSummary).filter((s): s is StudioSummary => !!s);
  },

  async get(db: SqlDatabase, id: ID): Promise<StudioRecord | null> {
    const r = await db.getFirstAsync<Row>(
      `SELECT ${SUMMARY_COLUMNS}, a.content, a.warnings, a.state, (a.previous_content IS NOT NULL) AS has_previous ${FROM} WHERE a.id = ?`,
      [id],
    );
    if (!r) return null;
    const summary = mapSummary(r);
    if (!summary) return null;
    return {
      ...summary,
      contentJson: r.content ?? '',
      warnings: parseJson<string[]>(r.warnings, []).filter((w) => typeof w === 'string'),
      state: parseJson<unknown>(r.state, {}),
      hasPrevious: !!r.has_previous,
    };
  },

  /** The latest output with the same inputs (any prompt version), for the cache. */
  async findCached(db: SqlDatabase, kind: StudioKind, inputsHash: string): Promise<StudioSummary | null> {
    const r = await db.getFirstAsync<Row>(`SELECT ${SUMMARY_COLUMNS} ${FROM} WHERE a.kind = ? AND a.inputs_hash = ? ORDER BY a.generated_at DESC LIMIT 1`, [kind, inputsHash]);
    return r ? mapSummary(r) : null;
  },

  async create(db: SqlDatabase, input: NewArtifact, now = Date.now()): Promise<ID> {
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO studio_artifacts (id, kind, title, course_id, concept_id, topic, settings, sources, inputs_hash, prompt_version, schema_version,
         content, warnings, model, state, generated_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?)`,
      [
        id,
        input.kind,
        clampTitle(input.title),
        input.courseId,
        input.conceptId,
        input.topic,
        JSON.stringify(input.settings),
        JSON.stringify(input.sources),
        input.inputsHash,
        input.promptVersion,
        input.schemaVersion,
        input.contentJson,
        JSON.stringify(input.warnings),
        input.model,
        now,
        now,
        now,
      ],
    );
    return id;
  },

  /**
   * Replaces the content with a regenerated version. The replaced version is
   * kept (one level) so the regeneration can be undone; progress is reset
   * because it belonged to the old content.
   */
  async replaceContent(
    db: SqlDatabase,
    id: ID,
    next: Pick<NewArtifact, 'title' | 'contentJson' | 'warnings' | 'model' | 'inputsHash' | 'promptVersion' | 'schemaVersion' | 'sources'>,
    now = Date.now(),
  ): Promise<void> {
    const current = await this.get(db, id);
    if (!current) throw new Error('That Studio item no longer exists');
    const previous: Previous = {
      contentJson: current.contentJson,
      warnings: current.warnings,
      model: current.model,
      inputsHash: current.inputsHash,
      promptVersion: current.promptVersion,
      schemaVersion: current.schemaVersion,
      title: current.title,
      generatedAt: current.generatedAt,
    };
    await db.runAsync(
      `UPDATE studio_artifacts SET title = ?, content = ?, warnings = ?, model = ?, inputs_hash = ?, prompt_version = ?, schema_version = ?, sources = ?,
         previous_content = ?, state = '{}', generated_at = ?, updated_at = ? WHERE id = ?`,
      [
        clampTitle(next.title),
        next.contentJson,
        JSON.stringify(next.warnings),
        next.model,
        next.inputsHash,
        next.promptVersion,
        next.schemaVersion,
        JSON.stringify(next.sources),
        JSON.stringify(previous),
        now,
        now,
        id,
      ],
    );
    await db.runAsync('DELETE FROM studio_questions WHERE artifact_id = ?', [id]);
  },

  /** Restores the version replaced by the last regeneration. */
  async undoRegenerate(db: SqlDatabase, id: ID, now = Date.now()): Promise<boolean> {
    const row = await db.getFirstAsync<{ previous_content: string | null }>('SELECT previous_content FROM studio_artifacts WHERE id = ?', [id]);
    const prev = parseJson<Previous | null>(row?.previous_content, null);
    if (!prev || typeof prev.contentJson !== 'string') return false;
    await db.runAsync(
      `UPDATE studio_artifacts SET title = ?, content = ?, warnings = ?, model = ?, inputs_hash = ?, prompt_version = ?, schema_version = ?,
         previous_content = NULL, state = '{}', generated_at = ?, updated_at = ? WHERE id = ?`,
      [clampTitle(prev.title), prev.contentJson, JSON.stringify(prev.warnings ?? []), prev.model ?? null, prev.inputsHash, prev.promptVersion, prev.schemaVersion, prev.generatedAt, now, id],
    );
    return true;
  },

  async saveState(db: SqlDatabase, id: ID, state: unknown): Promise<void> {
    // Progress does not count as an edit, so it does not reorder the list.
    await db.runAsync('UPDATE studio_artifacts SET state = ? WHERE id = ?', [JSON.stringify(state ?? {}), id]);
  },

  async rename(db: SqlDatabase, id: ID, title: string, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE studio_artifacts SET title = ?, updated_at = ? WHERE id = ?', [clampTitle(title), now, id]);
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM studio_artifacts WHERE id = ?', [id]);
  },

  async count(db: SqlDatabase): Promise<number> {
    const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM studio_artifacts');
    return r?.n ?? 0;
  },

  // ---- Sources ---------------------------------------------------------------------------

  /** When each notebook page last changed (ink edits update it). */
  async pageVersions(db: SqlDatabase, pageIds: readonly ID[]): Promise<Map<ID, number>> {
    const out = new Map<ID, number>();
    for (let i = 0; i < pageIds.length; i += 400) {
      const chunk = pageIds.slice(i, i + 400);
      if (!chunk.length) continue;
      const rows = await db.getAllAsync<{ id: string; updated_at: number }>(
        `SELECT id, updated_at FROM notebook_pages WHERE id IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      for (const r of rows) out.set(r.id, r.updated_at);
    }
    return out;
  },

  /** Drops sources (and notebook pages) that were deleted; counts what was dropped. */
  async presentSources(db: SqlDatabase, sources: readonly StudioSource[]): Promise<{ present: StudioSource[]; missing: number }> {
    const present: StudioSource[] = [];
    let missing = 0;
    for (const s of sources) {
      if (s.kind === 'document') {
        const doc = await db.getFirstAsync<{ page_count: number | null }>('SELECT page_count FROM documents WHERE id = ? AND deleted_at IS NULL', [s.documentId]);
        if (!doc) {
          missing++;
          continue;
        }
        const count = doc.page_count;
        const pages = count == null ? s.pages : s.pages.filter((p) => p < count);
        if (pages.length < s.pages.length) missing++;
        if (pages.length) present.push({ ...s, pages });
      } else {
        const versions = await this.pageVersions(db, s.pageIds);
        const keep = s.pageIds.map((id, i) => ({ id, n: s.pageNumbers[i] ?? i + 1 })).filter((p) => versions.has(p.id));
        if (keep.length < s.pageIds.length) missing++;
        if (keep.length) present.push({ ...s, pageIds: keep.map((p) => p.id), pageNumbers: keep.map((p) => p.n) });
      }
    }
    return { present, missing };
  },

  // ---- Questions asked during audio ------------------------------------------------------

  async listQuestions(db: SqlDatabase, artifactId: ID): Promise<StudioQuestion[]> {
    const rows = await db.getAllAsync<{ id: string; artifact_id: string; chapter: number; segment: number; question: string; answer: string; status: string; model: string | null; created_at: number }>(
      'SELECT * FROM studio_questions WHERE artifact_id = ? ORDER BY created_at, id',
      [artifactId],
    );
    return rows.map((r) => ({
      id: r.id,
      artifactId: r.artifact_id,
      chapter: r.chapter,
      segment: r.segment,
      question: r.question,
      answer: r.answer,
      status: r.status === 'streaming' || r.status === 'error' ? r.status : 'complete',
      model: r.model,
      createdAt: r.created_at,
    }));
  },

  async addQuestion(db: SqlDatabase, input: { artifactId: ID; chapter: number; segment: number; question: string }, now = Date.now()): Promise<ID> {
    const id = createId(now);
    await db.runAsync("INSERT INTO studio_questions (id, artifact_id, chapter, segment, question, answer, status, created_at) VALUES (?, ?, ?, ?, ?, '', 'streaming', ?)", [
      id,
      input.artifactId,
      input.chapter,
      input.segment,
      input.question.trim().slice(0, 2000),
      now,
    ]);
    return id;
  },

  async finishQuestion(db: SqlDatabase, id: ID, patch: { answer: string; status: 'complete' | 'error'; model?: string | null }): Promise<void> {
    await db.runAsync('UPDATE studio_questions SET answer = ?, status = ?, model = ? WHERE id = ?', [patch.answer, patch.status, patch.model ?? null, id]);
  },

  async removeQuestion(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM studio_questions WHERE id = ?', [id]);
  },

  /** Questions left streaming when the app closed are marked as failed. */
  async recoverInterrupted(db: SqlDatabase): Promise<void> {
    await db.runAsync("UPDATE studio_questions SET status = 'error' WHERE status = 'streaming'");
  },
};
