import type { MaterialItem } from '@/services/ai/material';
import type { ID } from '@/types/models';
import { createId } from '@/utils/id';

import type { SqlDatabase } from '../types';

/**
 * Stored as plain text in ai_conversations.mode (no CHECK constraint), so new
 * modes need no migration; unknown values read back as 'explain'.
 */
export const TUTOR_MODES = [
  // The original eight (ids are stored in existing conversations; never rename).
  'explain',
  'teach',
  'guide',
  'quiz',
  'check',
  'exam_prep',
  'summarize',
  'study_guide',
  // Added with tutor prompt 2.0.0.
  'discovery',
  'first_principles',
  'professor',
  'explain_notes',
  'active_recall',
  'challenge',
  'research',
  'teach_back',
  'why_stuck',
  'bridge',
  'invent',
  'applied',
] as const;

export type TutorMode = (typeof TUTOR_MODES)[number];

export type MessageStatus = 'pending' | 'streaming' | 'complete' | 'error' | 'stopped';

export type Conversation = {
  id: ID;
  courseId: ID | null;
  title: string;
  mode: TutorMode;
  model: string | null;
  /** Material attached to the whole conversation (sent with every request). Photos are never stored here. */
  context: MaterialItem[];
  createdAt: number;
  updatedAt: number;
  courseName: string | null;
  courseColor: string | null;
  messageCount: number;
};

/** What was attached to one user message, for display (images are not stored). */
export type MessageAttachments = { lines: string[]; images?: number };

export type TutorMessage = {
  id: ID;
  conversationId: ID;
  role: 'user' | 'assistant';
  content: string;
  attachments: MessageAttachments | null;
  status: MessageStatus;
  model: string | null;
  error: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  createdAt: number;
};

export type StudyGuide = {
  id: ID;
  courseId: ID | null;
  title: string;
  content: string;
  sources: string[];
  createdAt: number;
  updatedAt: number;
};

type ConversationRow = {
  id: string;
  course_id: string | null;
  title: string;
  mode: string;
  model: string | null;
  context: string | null;
  created_at: number;
  updated_at: number;
  course_name: string | null;
  course_color: string | null;
  message_count: number;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  attachments: string | null;
  status: string;
  model: string | null;
  error: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  created_at: number;
};

const MODES: readonly TutorMode[] = TUTOR_MODES;

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/** Only document and notebook references are kept; image data never goes into the database. */
function storableContext(items: MaterialItem[]): MaterialItem[] {
  return items.filter((it) => it.kind !== 'image');
}

const mapConversation = (r: ConversationRow): Conversation => ({
  id: r.id,
  courseId: r.course_id,
  title: r.title,
  mode: (MODES as readonly string[]).includes(r.mode) ? (r.mode as TutorMode) : 'explain',
  model: r.model,
  context: storableContext(parseJson<MaterialItem[]>(r.context, [])),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  courseName: r.course_name,
  courseColor: r.course_color,
  messageCount: r.message_count,
});

const mapMessage = (r: MessageRow): TutorMessage => ({
  id: r.id,
  conversationId: r.conversation_id,
  role: r.role === 'assistant' ? 'assistant' : 'user',
  content: r.content,
  attachments: parseJson<MessageAttachments | null>(r.attachments, null),
  status: r.status as MessageStatus,
  model: r.model,
  error: r.error,
  tokensIn: r.tokens_in,
  tokensOut: r.tokens_out,
  createdAt: r.created_at,
});

const SELECT_CONVERSATION = `
  SELECT v.*, c.name AS course_name, c.color AS course_color,
         (SELECT COUNT(*) FROM ai_messages m WHERE m.conversation_id = v.id) AS message_count
  FROM ai_conversations v LEFT JOIN courses c ON c.id = v.course_id`;

export const tutorRepo = {
  async list(db: SqlDatabase, opts: { courseId?: ID; limit?: number } = {}): Promise<Conversation[]> {
    const rows = await db.getAllAsync<ConversationRow>(
      `${SELECT_CONVERSATION} WHERE v.archived_at IS NULL ${opts.courseId ? 'AND v.course_id = ?' : ''}
       ORDER BY v.updated_at DESC LIMIT ?`,
      opts.courseId ? [opts.courseId, opts.limit ?? 200] : [opts.limit ?? 200],
    );
    return rows.map(mapConversation);
  },

  async get(db: SqlDatabase, id: ID): Promise<Conversation | null> {
    const row = await db.getFirstAsync<ConversationRow>(`${SELECT_CONVERSATION} WHERE v.id = ?`, [id]);
    return row ? mapConversation(row) : null;
  },

  async create(
    db: SqlDatabase,
    input: { courseId: ID | null; mode: TutorMode; title?: string; context?: MaterialItem[] },
    now = Date.now(),
  ): Promise<ID> {
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO ai_conversations (id, course_id, title, mode, context, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, input.courseId, (input.title ?? 'New conversation').slice(0, 160), input.mode, JSON.stringify(storableContext(input.context ?? [])), now, now],
    );
    return id;
  },

  async update(
    db: SqlDatabase,
    id: ID,
    patch: Partial<{ title: string; mode: TutorMode; courseId: ID | null; context: MaterialItem[]; model: string }>,
    now = Date.now(),
  ): Promise<void> {
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.title !== undefined) {
      sets.push('title = ?');
      params.push(patch.title.trim().slice(0, 160) || 'Untitled conversation');
    }
    if (patch.mode !== undefined) {
      sets.push('mode = ?');
      params.push(patch.mode);
    }
    if (patch.courseId !== undefined) {
      sets.push('course_id = ?');
      params.push(patch.courseId);
    }
    if (patch.context !== undefined) {
      sets.push('context = ?');
      params.push(JSON.stringify(storableContext(patch.context)));
    }
    if (patch.model !== undefined) {
      sets.push('model = ?');
      params.push(patch.model);
    }
    sets.push('updated_at = ?');
    params.push(now, id);
    await db.runAsync(`UPDATE ai_conversations SET ${sets.join(', ')} WHERE id = ?`, params);
  },

  async remove(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM ai_conversations WHERE id = ?', [id]);
  },

  async messages(db: SqlDatabase, conversationId: ID): Promise<TutorMessage[]> {
    const rows = await db.getAllAsync<MessageRow>(
      'SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY created_at, id',
      [conversationId],
    );
    return rows.map(mapMessage);
  },

  async addMessage(
    db: SqlDatabase,
    input: { conversationId: ID; role: 'user' | 'assistant'; content: string; attachments?: MessageAttachments | null; status?: MessageStatus },
    now = Date.now(),
  ): Promise<ID> {
    const id = createId(now);
    await db.runAsync(
      'INSERT INTO ai_messages (id, conversation_id, role, content, attachments, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, input.conversationId, input.role, input.content, input.attachments ? JSON.stringify(input.attachments) : null, input.status ?? 'complete', now],
    );
    await db.runAsync('UPDATE ai_conversations SET updated_at = ? WHERE id = ?', [now, input.conversationId]);
    return id;
  },

  async finishMessage(
    db: SqlDatabase,
    id: ID,
    patch: { content: string; status: MessageStatus; model?: string | null; error?: string | null; tokensIn?: number | null; tokensOut?: number | null },
  ): Promise<void> {
    await db.runAsync('UPDATE ai_messages SET content = ?, status = ?, model = ?, error = ?, tokens_in = ?, tokens_out = ? WHERE id = ?', [
      patch.content,
      patch.status,
      patch.model ?? null,
      patch.error ?? null,
      patch.tokensIn ?? null,
      patch.tokensOut ?? null,
      id,
    ]);
  },

  async deleteMessage(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM ai_messages WHERE id = ?', [id]);
  },

  /**
   * Answers left "streaming" when the app was closed mid-answer are marked as
   * stopped, so they show what arrived instead of spinning forever.
   */
  async recoverInterrupted(db: SqlDatabase): Promise<void> {
    await db.runAsync("UPDATE ai_messages SET status = 'stopped' WHERE status IN ('streaming', 'pending')");
  },

  // ---- Study guides -----------------------------------------------------------
  async listGuides(db: SqlDatabase, opts: { courseId?: ID } = {}): Promise<StudyGuide[]> {
    const rows = await db.getAllAsync<{ id: string; course_id: string | null; title: string; content: string; sources: string | null; created_at: number; updated_at: number }>(
      `SELECT * FROM study_guides ${opts.courseId ? 'WHERE course_id = ?' : ''} ORDER BY updated_at DESC`,
      opts.courseId ? [opts.courseId] : [],
    );
    return rows.map((r) => ({
      id: r.id,
      courseId: r.course_id,
      title: r.title,
      content: r.content,
      sources: parseJson<string[]>(r.sources, []),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  },

  async getGuide(db: SqlDatabase, id: ID): Promise<StudyGuide | null> {
    const all = await db.getAllAsync<{ id: string; course_id: string | null; title: string; content: string; sources: string | null; created_at: number; updated_at: number }>(
      'SELECT * FROM study_guides WHERE id = ?',
      [id],
    );
    const r = all[0];
    return r
      ? { id: r.id, courseId: r.course_id, title: r.title, content: r.content, sources: parseJson<string[]>(r.sources, []), createdAt: r.created_at, updatedAt: r.updated_at }
      : null;
  },

  async saveGuide(db: SqlDatabase, input: { courseId: ID | null; title: string; content: string; sources: string[] }, now = Date.now()): Promise<ID> {
    const id = createId(now);
    await db.runAsync('INSERT INTO study_guides (id, course_id, title, content, sources, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      id,
      input.courseId,
      input.title.trim().slice(0, 160) || 'Study guide',
      input.content,
      JSON.stringify(input.sources),
      now,
      now,
    ]);
    return id;
  },

  async renameGuide(db: SqlDatabase, id: ID, title: string, now = Date.now()): Promise<void> {
    await db.runAsync('UPDATE study_guides SET title = ?, updated_at = ? WHERE id = ?', [title.trim().slice(0, 160) || 'Study guide', now, id]);
  },

  async removeGuide(db: SqlDatabase, id: ID): Promise<void> {
    await db.runAsync('DELETE FROM study_guides WHERE id = ?', [id]);
  },
};

/** A short title from the first question, for new conversations. */
export function titleFrom(text: string): string {
  const clean = text.replace(/[`*_#>$\\]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'New conversation';
  return clean.length <= 60 ? clean : `${clean.slice(0, 57).replace(/\s+\S*$/, '')}…`;
}
