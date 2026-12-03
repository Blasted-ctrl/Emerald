import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

export const WORKSPACE_TEMPLATES = ['lecture', 'homework', 'exam', 'research', 'programming', 'math'] as const;
export type WorkspaceTemplate = (typeof WORKSPACE_TEMPLATES)[number];

export const WORKSPACE_TOOLS = ['focus', 'formulas', 'verify', 'stuck', 'challenges'] as const;
export type WorkspaceTool = (typeof WORKSPACE_TOOLS)[number];

export type PaneKind = 'notebook' | 'document' | 'tutor';
export type PaneRef = { kind: PaneKind; id: string };

export type Workspace = {
  id: string;
  name: string;
  template: WorkspaceTemplate;
  left: PaneRef | null;
  right: PaneRef | null;
  ratio: number;
  tools: WorkspaceTool[];
  courseId: string | null;
  lastOpenedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type WorkspaceInput = Pick<Workspace, 'name' | 'template' | 'left' | 'right' | 'ratio' | 'tools' | 'courseId'>;

type Row = {
  id: string;
  name: string;
  template: string;
  left_pane: string | null;
  right_pane: string | null;
  ratio: number;
  tools: string;
  course_id: string | null;
  last_opened_at: number | null;
  created_at: number;
  updated_at: number;
};

export function parsePane(v: string | null | undefined): PaneRef | null {
  if (!v) return null;
  const i = v.indexOf(':');
  const kind = v.slice(0, i);
  const id = v.slice(i + 1);
  if (i > 0 && id && (kind === 'notebook' || kind === 'document' || kind === 'tutor')) return { kind, id };
  return null;
}

export const paneKey = (p: PaneRef | null): string | null => (p ? `${p.kind}:${p.id}` : null);

export const clampRatio = (r: number) => (Number.isFinite(r) ? Math.min(0.75, Math.max(0.25, r)) : 0.5);

function parseTools(json: string): WorkspaceTool[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? (v.filter((t) => (WORKSPACE_TOOLS as readonly unknown[]).includes(t)) as WorkspaceTool[]) : [];
  } catch {
    return [];
  }
}

const map = (r: Row): Workspace => ({
  id: r.id,
  name: r.name,
  template: (WORKSPACE_TEMPLATES as readonly string[]).includes(r.template) ? (r.template as WorkspaceTemplate) : 'lecture',
  left: parsePane(r.left_pane),
  right: parsePane(r.right_pane),
  ratio: clampRatio(r.ratio),
  tools: parseTools(r.tools),
  courseId: r.course_id,
  lastOpenedAt: r.last_opened_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export function validateWorkspace(input: Pick<WorkspaceInput, 'name' | 'template'>): string | null {
  if (!input.name.trim()) return 'Give the workspace a name';
  if (!(WORKSPACE_TEMPLATES as readonly string[]).includes(input.template)) return 'Unknown template';
  return null;
}

export const workspacesRepo = {
  /** Most recently opened first, then newest. */
  async list(db: SqlDatabase): Promise<Workspace[]> {
    const rows = await db.getAllAsync<Row>('SELECT * FROM workspaces ORDER BY COALESCE(last_opened_at, created_at) DESC');
    return rows.map(map);
  },

  async get(db: SqlDatabase, id: string): Promise<Workspace | null> {
    const row = await db.getFirstAsync<Row>('SELECT * FROM workspaces WHERE id = ?', [id]);
    return row ? map(row) : null;
  },

  async create(db: SqlDatabase, input: WorkspaceInput, now = Date.now()): Promise<string> {
    const problem = validateWorkspace(input);
    if (problem) throw new Error(problem);
    const id = createId(now);
    await db.runAsync(
      `INSERT INTO workspaces (id, name, template, left_pane, right_pane, ratio, tools, course_id, last_opened_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [id, input.name.trim(), input.template, paneKey(input.left), paneKey(input.right), clampRatio(input.ratio), JSON.stringify(input.tools), input.courseId, now, now],
    );
    return id;
  },

  async update(db: SqlDatabase, id: string, input: WorkspaceInput, now = Date.now()): Promise<void> {
    const problem = validateWorkspace(input);
    if (problem) throw new Error(problem);
    await db.runAsync(
      'UPDATE workspaces SET name = ?, template = ?, left_pane = ?, right_pane = ?, ratio = ?, tools = ?, course_id = ?, updated_at = ? WHERE id = ?',
      [input.name.trim(), input.template, paneKey(input.left), paneKey(input.right), clampRatio(input.ratio), JSON.stringify(input.tools), input.courseId, now, id],
    );
  },

  /** Saves the layout as the student changes it in the split view. */
  async saveLayout(db: SqlDatabase, id: string, layout: { left: PaneRef | null; right: PaneRef | null; ratio: number }, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE workspaces SET left_pane = ?, right_pane = ?, ratio = ?, updated_at = ? WHERE id = ?', [
      paneKey(layout.left),
      paneKey(layout.right),
      clampRatio(layout.ratio),
      now,
      id,
    ]);
  },

  async markOpened(db: SqlDatabase, id: string, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE workspaces SET last_opened_at = ? WHERE id = ?', [now, id]);
  },

  async remove(db: SqlDatabase, id: string): Promise<void> {
    await db.runAsync('DELETE FROM workspaces WHERE id = ?', [id]);
  },

  /** Titles for pane references, or null where the target no longer exists. */
  async paneTitle(db: SqlDatabase, p: PaneRef | null): Promise<string | null> {
    if (!p) return null;
    if (p.kind === 'tutor' && p.id === 'new') return 'New tutor conversation';
    const table = p.kind === 'notebook' ? 'notebooks' : p.kind === 'document' ? 'documents' : 'ai_conversations';
    const row = await db.getFirstAsync<{ title: string }>(`SELECT title FROM ${table} WHERE id = ?`, [p.id]);
    return row?.title ?? null;
  },
};
