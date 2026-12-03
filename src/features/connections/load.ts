import type { Concept, ConceptEdge } from '@/database/repositories/knowledge';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import type { SqlDatabase } from '@/database/types';
import { CATALOGUE, catalogueEntry } from '@/features/lab/catalogue';

import { matchConcepts, rankConcepts } from './match';

export type ContextKind = 'notebook' | 'document' | 'tutor' | 'practice' | 'lab' | 'concept';
export const CONTEXT_KINDS: readonly ContextKind[] = [
  'notebook',
  'document',
  'tutor',
  'practice',
  'lab',
  'concept',
];
export type ContextRef = { kind: ContextKind; id: string };

export const CONTEXT_LABELS: Record<ContextKind, string> = {
  notebook: 'Notebook',
  document: 'Document',
  tutor: 'Tutor conversation',
  practice: 'Practice exam',
  lab: 'Lab simulation',
  concept: 'Concept',
};

export function parseContext(v: string | undefined): ContextRef | null {
  if (!v) return null;
  const i = v.indexOf(':');
  const kind = v.slice(0, i) as ContextKind;
  const id = v.slice(i + 1);
  return i > 0 && id && CONTEXT_KINDS.includes(kind) ? { kind, id } : null;
}

export type LoadedContext = {
  ref: ContextRef;
  title: string;
  courseId: string | null;
  explicit: string[];
  text: string;
};

/** Characters of text read from one item; enough for long notes, bounded for speed. */
export const TEXT_BUDGET = 200_000;

async function sourceText(
  db: SqlDatabase,
  kind: 'notebook' | 'document',
  refId: string,
): Promise<string> {
  const rows = await db.getAllAsync<{ text: string }>(
    `SELECT c.text FROM source_chunks c JOIN sources s ON s.id = c.source_id WHERE s.kind = ? AND s.ref_id = ? ORDER BY c.ordinal`,
    [kind, refId],
  );
  return rows
    .map((r) => r.text)
    .join('\n')
    .slice(0, TEXT_BUDGET);
}

export async function loadContext(db: SqlDatabase, ref: ContextRef): Promise<LoadedContext | null> {
  switch (ref.kind) {
    case 'notebook':
    case 'document': {
      const table = ref.kind === 'notebook' ? 'notebooks' : 'documents';
      const row = await db.getFirstAsync<{ title: string; course_id: string | null }>(
        `SELECT title, course_id FROM ${table} WHERE id = ?`,
        [ref.id],
      );
      if (!row) return null;
      const text = await sourceText(db, ref.kind, ref.id);
      return {
        ref,
        title: row.title,
        courseId: row.course_id,
        explicit: [],
        text: `${row.title}\n${text}`,
      };
    }
    case 'tutor': {
      const row = await db.getFirstAsync<{ title: string; course_id: string | null }>(
        'SELECT title, course_id FROM ai_conversations WHERE id = ?',
        [ref.id],
      );
      if (!row) return null;
      const msgs = await db.getAllAsync<{ content: string }>(
        "SELECT content FROM ai_messages WHERE conversation_id = ? AND role != 'system' ORDER BY created_at",
        [ref.id],
      );
      return {
        ref,
        title: row.title,
        courseId: row.course_id,
        explicit: [],
        text: `${row.title}\n${msgs.map((m) => m.content).join('\n')}`.slice(0, TEXT_BUDGET),
      };
    }
    case 'practice': {
      const row = await db.getFirstAsync<{
        title: string;
        description: string;
        course_id: string | null;
      }>('SELECT title, description, course_id FROM practice_exams WHERE id = ?', [ref.id]);
      if (!row) return null;
      const qs = await db.getAllAsync<{
        prompt: string;
        explanation: string;
        concept_id: string | null;
      }>(
        `SELECT q.prompt, q.explanation, k.id AS concept_id FROM questions q LEFT JOIN concepts k ON k.topic_id = q.topic_id AND q.topic_id IS NOT NULL
         WHERE q.exam_id = ? ORDER BY q.position`,
        [ref.id],
      );
      const explicit = [...new Set(qs.map((q) => q.concept_id).filter((x): x is string => !!x))];
      return {
        ref,
        title: row.title,
        courseId: row.course_id,
        explicit,
        text: [row.title, row.description, ...qs.flatMap((q) => [q.prompt, q.explanation])].join(
          '\n',
        ),
      };
    }
    case 'lab': {
      const e = catalogueEntry(ref.id);
      if (!e) return null;
      return {
        ref,
        title: e.title,
        courseId: null,
        explicit: [],
        text: `${e.title}\n${e.summary}\n${e.assumptions}`,
      };
    }
    case 'concept': {
      const c = await knowledgeRepo.getConcept(db, ref.id);
      if (!c) return null;
      return { ref, title: c.name, courseId: c.courseId, explicit: [c.id], text: '' };
    }
  }
}

export type RelatedItem = { ref: ContextRef; title: string };
export type ConceptConnections = {
  concept: Concept;
  mentions: number;
  edges: { edge: ConceptEdge; other: Concept; outgoing: boolean }[];
  /** Other work that mentions or practises this concept. */
  related: RelatedItem[];
};

export const MAX_CONCEPTS = 8;
export const MAX_RELATED = 6;

/**
 * Concepts found in an item, each with its accepted connections and the other
 * notes, documents, conversations, practice exams and simulations that mention it.
 */
export async function loadConnections(
  db: SqlDatabase,
  ctx: LoadedContext,
): Promise<ConceptConnections[]> {
  const concepts = await knowledgeRepo.listConcepts(db);
  const byId = new Map(concepts.map((c) => [c.id, c]));
  // Prefer the item's own course when names clash across courses.
  const pool = ctx.courseId
    ? [...concepts].sort(
        (a, b) => Number(b.courseId === ctx.courseId) - Number(a.courseId === ctx.courseId),
      )
    : concepts;
  const hits = matchConcepts(ctx.text, dedupeByName(pool));
  const ids = rankConcepts(
    ctx.explicit.filter((id) => byId.has(id)),
    hits,
    new Map(concepts.map((c) => [c.id, c.name])),
    MAX_CONCEPTS,
  );
  const edges = (await knowledgeRepo.listEdges(db)).filter((e) => e.status === 'accepted');
  const out: ConceptConnections[] = [];
  for (const id of ids) {
    const concept = byId.get(id)!;
    const own = edges
      .filter((e) => e.fromId === id || e.toId === id)
      .map((edge) => ({
        edge,
        other: byId.get(edge.fromId === id ? edge.toId : edge.fromId)!,
        outgoing: edge.fromId === id,
      }))
      .filter((x) => x.other)
      .sort((a, b) => b.edge.confidence - a.edge.confidence);
    out.push({
      concept,
      mentions: hits.get(id) ?? 0,
      edges: own,
      related: await relatedItems(db, concept, ctx.ref),
    });
  }
  return out;
}

/** One concept per name, keeping the first (the item's course comes first). */
function dedupeByName(concepts: readonly Concept[]): Concept[] {
  const seen = new Set<string>();
  return concepts.filter((c) => {
    const k = c.name.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** How many rows each LIKE search reads before the whole-word filter. */
const CANDIDATES = 80;

function uniqueBy<T>(rows: readonly T[], key: (r: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const k = key(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const likeTerm = (name: string) => `%${name.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export async function relatedItems(
  db: SqlDatabase,
  concept: Concept,
  exclude: ContextRef,
): Promise<RelatedItem[]> {
  const like = likeTerm(concept.name);
  // LIKE finds candidates cheaply; a whole-word match then drops substring
  // hits such as "rate" inside "integrate".
  const named = [{ id: concept.id, name: concept.name }];
  const mentions = (...texts: (string | null)[]) =>
    matchConcepts(texts.filter(Boolean).join('\n'), named).size > 0;
  const [sourceRows, convRows, examRows] = await Promise.all([
    db.getAllAsync<{ kind: 'notebook' | 'document'; ref_id: string; title: string; text: string }>(
      `SELECT s.kind, s.ref_id, s.title, c.text FROM sources s JOIN source_chunks c ON c.source_id = s.id
       WHERE c.text LIKE ? ESCAPE '\\' OR s.title LIKE ? ESCAPE '\\' LIMIT ${CANDIDATES}`,
      [like, like],
    ),
    db.getAllAsync<{ id: string; title: string; content: string | null }>(
      `SELECT a.id, a.title, m.content FROM ai_conversations a LEFT JOIN ai_messages m ON m.conversation_id = a.id
       WHERE a.title LIKE ? ESCAPE '\\' OR m.content LIKE ? ESCAPE '\\' ORDER BY a.updated_at DESC LIMIT ${CANDIDATES}`,
      [like, like],
    ),
    db.getAllAsync<{ id: string; title: string; prompt: string; topical: number }>(
      `SELECT p.id, p.title, q.prompt, (q.topic_id IS NOT NULL AND q.topic_id = ?) AS topical
       FROM practice_exams p JOIN questions q ON q.exam_id = p.id
       WHERE q.prompt LIKE ? ESCAPE '\\' OR (q.topic_id IS NOT NULL AND q.topic_id = ?) LIMIT ${CANDIDATES}`,
      [concept.topicId ?? '', like, concept.topicId ?? ''],
    ),
  ]);
  const sources = uniqueBy(
    sourceRows.filter((r) => mentions(r.title, r.text)),
    (r) => `${r.kind}:${r.ref_id}`,
  ).slice(0, 12);
  const convs = uniqueBy(convRows.filter((r) => mentions(r.title, r.content)), (r) => r.id).slice(0, 6);
  const exams = uniqueBy(examRows.filter((r) => r.topical || mentions(r.prompt)), (r) => r.id).slice(0, 6);
  const lab = CATALOGUE.filter(
    (e) => matchConcepts(`${e.title}\n${e.summary}`, [{ id: concept.id, name: concept.name }]).size,
  ).map((e) => ({
    ref: { kind: 'lab' as const, id: e.id },
    title: e.title,
  }));
  const all: RelatedItem[] = [
    ...sources.map((s) => ({ ref: { kind: s.kind, id: s.ref_id }, title: s.title })),
    ...exams.map((e) => ({ ref: { kind: 'practice' as const, id: e.id }, title: e.title })),
    ...lab,
    ...convs.map((c) => ({ ref: { kind: 'tutor' as const, id: c.id }, title: c.title })),
  ];
  return all
    .filter((r) => !(r.ref.kind === exclude.kind && r.ref.id === exclude.id))
    .slice(0, MAX_RELATED);
}
