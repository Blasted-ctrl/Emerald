import { catalogueEntry } from '@/features/lab/catalogue';
import { clampToPage, type Box } from '@/features/notebooks/embeds/layout';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * Blocks embedded on notebook pages: tappable cards that open a lesson, a Lab
 * experiment, a formula or a flashcard deck. Stored apart from the ink, in
 * page coordinates, and drawn over the page like link badges.
 */
export const EMBED_KINDS = ['lesson', 'lab_experiment', 'lab_entry', 'formula', 'flashcard_deck'] as const;
export type EmbedKind = (typeof EMBED_KINDS)[number];

export const EMBED_KIND_LABELS: Record<EmbedKind, string> = {
  lesson: 'Lesson',
  lab_experiment: 'Lab experiment',
  lab_entry: 'Lab simulation',
  formula: 'Formula',
  flashcard_deck: 'Flashcard deck',
};

export type PageEmbed = Box & {
  id: ID;
  notebookId: ID;
  pageId: ID;
  kind: EmbedKind;
  targetId: string;
  /** What the card shows; empty when the target is gone. */
  title: string;
  detail: string;
  /** For saved Lab experiments: the visualisation type, used to open it. */
  labKind: string | null;
  /** The target no longer exists (only possible for catalogue ids that were renamed). */
  missing: boolean;
  createdAt: number;
};

export type EmbedInput = Box & { notebookId: ID; pageId: ID; kind: EmbedKind; targetId: string };

type Row = {
  id: string;
  notebook_id: string;
  page_id: string;
  kind: string;
  target_id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  created_at: number;
  t_title: string | null;
  t_detail: string | null;
  t_kind: string | null;
};

const SELECT = `
  SELECT e.*,
    CASE e.kind
      WHEN 'lesson' THEN (SELECT title FROM lessons WHERE id = e.target_id)
      WHEN 'lab_experiment' THEN (SELECT title FROM lab_experiments WHERE id = e.target_id)
      WHEN 'formula' THEN (SELECT name FROM formulas WHERE id = e.target_id)
      WHEN 'flashcard_deck' THEN (SELECT name FROM flashcard_decks WHERE id = e.target_id)
    END AS t_title,
    CASE e.kind
      WHEN 'lesson' THEN (SELECT block_count FROM lessons WHERE id = e.target_id)
      WHEN 'formula' THEN (SELECT COALESCE(NULLIF(TRIM(purpose), ''), expression) FROM formulas WHERE id = e.target_id)
      WHEN 'flashcard_deck' THEN (SELECT COUNT(*) FROM flashcards WHERE deck_id = e.target_id)
    END AS t_detail,
    CASE e.kind WHEN 'lab_experiment' THEN (SELECT kind FROM lab_experiments WHERE id = e.target_id) END AS t_kind
  FROM page_embeds e`;

function describe(kind: EmbedKind, r: Row): { title: string; detail: string; missing: boolean } {
  if (kind === 'lab_entry') {
    const entry = catalogueEntry(r.target_id);
    return entry ? { title: entry.title, detail: entry.summary, missing: false } : { title: '', detail: '', missing: true };
  }
  if (r.t_title == null) return { title: '', detail: '', missing: true };
  const n = Number(r.t_detail ?? 0);
  switch (kind) {
    case 'lesson':
      return { title: r.t_title, detail: `${n} block${n === 1 ? '' : 's'}`, missing: false };
    case 'flashcard_deck':
      return { title: r.t_title, detail: `${n} card${n === 1 ? '' : 's'}`, missing: false };
    case 'formula':
      return { title: r.t_title, detail: r.t_detail ?? '', missing: false };
    default:
      return { title: r.t_title, detail: 'Saved experiment', missing: false };
  }
}

const map = (r: Row): PageEmbed => {
  const kind = (EMBED_KINDS as readonly string[]).includes(r.kind) ? (r.kind as EmbedKind) : 'lesson';
  return {
    id: r.id,
    notebookId: r.notebook_id,
    pageId: r.page_id,
    kind,
    targetId: r.target_id,
    x: r.x,
    y: r.y,
    width: r.width,
    height: r.height,
    ...describe(kind, r),
    labKind: r.t_kind,
    createdAt: r.created_at,
  };
};

/** Does the thing an embed points at exist? */
async function targetExists(db: SqlDatabase, kind: EmbedKind, id: string): Promise<boolean> {
  switch (kind) {
    case 'lab_entry':
      return !!catalogueEntry(id);
    case 'lesson':
      return !!(await db.getFirstAsync('SELECT 1 FROM lessons WHERE id = ?', [id]));
    case 'lab_experiment':
      return !!(await db.getFirstAsync('SELECT 1 FROM lab_experiments WHERE id = ?', [id]));
    case 'formula':
      return !!(await db.getFirstAsync('SELECT 1 FROM formulas WHERE id = ?', [id]));
    case 'flashcard_deck':
      return !!(await db.getFirstAsync('SELECT 1 FROM flashcard_decks WHERE id = ?', [id]));
  }
}

export const pageEmbedsRepo = {
  async forNotebook(db: SqlDatabase, notebookId: ID): Promise<PageEmbed[]> {
    const rows = await db.getAllAsync<Row>(`${SELECT} WHERE e.notebook_id = ? ORDER BY e.created_at, e.id`, [notebookId]);
    return rows.map(map);
  },

  async get(db: SqlDatabase, id: ID): Promise<PageEmbed | null> {
    const r = await db.getFirstAsync<Row>(`${SELECT} WHERE e.id = ?`, [id]);
    return r ? map(r) : null;
  },

  async create(db: SqlDatabase, input: EmbedInput, now = Date.now()): Promise<ID> {
    if (!(EMBED_KINDS as readonly string[]).includes(input.kind)) throw new Error('Unknown kind of block');
    const page = await db.getFirstAsync<{ width: number; height: number }>('SELECT width, height FROM notebook_pages WHERE id = ? AND notebook_id = ?', [
      input.pageId,
      input.notebookId,
    ]);
    if (!page) throw new Error('That page no longer exists');
    if (!(await targetExists(db, input.kind, input.targetId))) throw new Error(`That ${EMBED_KIND_LABELS[input.kind].toLowerCase()} no longer exists`);
    if (![input.x, input.y, input.width, input.height].every(Number.isFinite) || input.width <= 0 || input.height <= 0) throw new Error('The block needs a place on the page');
    const box = clampToPage(input, page.width, page.height);
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO page_embeds (id, notebook_id, page_id, kind, target_id, x, y, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, input.notebookId, input.pageId, input.kind, input.targetId, box.x, box.y, box.width, box.height, now],
    );
    return id;
  },

  /** Moves a card, kept inside its page. */
  async move(db: SqlDatabase, id: ID, to: { x: number; y: number }): Promise<void> {
    const r = await db.getFirstAsync<{ width: number; height: number; pw: number; ph: number }>(
      'SELECT e.width, e.height, p.width AS pw, p.height AS ph FROM page_embeds e JOIN notebook_pages p ON p.id = e.page_id WHERE e.id = ?',
      [id],
    );
    if (!r) throw new Error('That block is no longer on the page');
    const box = clampToPage({ x: to.x, y: to.y, width: r.width, height: r.height }, r.pw, r.ph);
    await db.runAsync('UPDATE page_embeds SET x = ?, y = ? WHERE id = ?', [box.x, box.y, id]);
  },

  /** Takes the card off the page; what it pointed at is not touched. */
  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM page_embeds WHERE id = ?', [id]);
  },
};
