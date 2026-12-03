import { LEVEL_LABELS, LEVELS } from '@/features/knowledge/model/types';

import type { SqlDatabase } from '../types';

/** Level label from the derived mastery cache, for concept subtitles. */
const LEVEL_CASE = `CASE mc.level ${LEVELS.map((l) => `WHEN '${l}' THEN '${LEVEL_LABELS[l]}'`).join(' ')} END`;

export type SearchKind =
  | 'course'
  | 'assignment'
  | 'exam'
  | 'folder'
  | 'notebook'
  | 'document'
  | 'flashcard'
  | 'conversation'
  | 'concept'
  | 'formula';

export type SearchResult = {
  kind: SearchKind;
  id: string;
  title: string;
  subtitle: string | null;
  courseId: string | null;
  courseColor: string | null;
  /** For conversations matched by message content: the matching snippet. */
  snippet: string | null;
};

/** Escapes LIKE wildcards so user input is matched literally. */
export function toLikePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const PER_KIND_LIMIT = 8;

/**
 * Global search across the user's material. Uses LIKE (case-insensitive for
 * ASCII) so it works on every platform build of SQLite, including web.
 */
export async function searchAll(db: SqlDatabase, rawQuery: string): Promise<SearchResult[]> {
  const query = rawQuery.trim();
  if (query.length < 2) return [];
  const p = toLikePattern(query);
  const esc = `ESCAPE '\\'`;

  const sql = `
    SELECT * FROM (
      SELECT 'course' AS kind, c.id, c.name AS title,
             NULLIF(TRIM(c.code || ' ' || c.professor), '') AS subtitle,
             c.id AS courseId, c.color AS courseColor, NULL AS snippet
      FROM courses c
      WHERE c.name LIKE ?1 ${esc} OR c.code LIKE ?1 ${esc} OR c.professor LIKE ?1 ${esc}
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'assignment', a.id, a.title, c.name, c.id, c.color, NULL
      FROM assignments a JOIN courses c ON c.id = a.course_id
      WHERE a.title LIKE ?1 ${esc} OR a.notes LIKE ?1 ${esc}
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'exam', e.id, e.title, c.name, c.id, c.color, NULL
      FROM exams e JOIN courses c ON c.id = e.course_id
      WHERE e.title LIKE ?1 ${esc} OR e.notes LIKE ?1 ${esc}
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'folder', f.id, f.name, p.name, NULL, f.color, NULL
      FROM folders f LEFT JOIN folders p ON p.id = f.parent_id
      WHERE f.deleted_at IS NULL AND f.name LIKE ?1 ${esc}
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'notebook', n.id, n.title, COALESCE(c.name, fo.name), c.id, COALESCE(c.color, fo.color), NULL
      FROM notebooks n LEFT JOIN courses c ON c.id = n.course_id LEFT JOIN folders fo ON fo.id = n.folder_id
      WHERE n.archived_at IS NULL AND n.deleted_at IS NULL
        AND (n.title LIKE ?1 ${esc} OR fo.name LIKE ?1 ${esc}
          OR EXISTS (SELECT 1 FROM notebook_tags nt JOIN tags t ON t.id = nt.tag_id
                     WHERE nt.notebook_id = n.id AND t.name LIKE ?1 ${esc}))
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'document', d.id, d.title, COALESCE(c.name, fo.name), c.id, COALESCE(c.color, fo.color), NULL
      FROM documents d LEFT JOIN courses c ON c.id = d.course_id LEFT JOIN folders fo ON fo.id = d.folder_id
      WHERE d.deleted_at IS NULL
        AND (d.title LIKE ?1 ${esc} OR d.file_name LIKE ?1 ${esc} OR fo.name LIKE ?1 ${esc}
          OR EXISTS (SELECT 1 FROM document_tags dt JOIN tags t ON t.id = dt.tag_id
                     WHERE dt.document_id = d.id AND t.name LIKE ?1 ${esc}))
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'flashcard', f.id, f.front, dk.name, c.id, c.color, NULL
      FROM flashcards f JOIN flashcard_decks dk ON dk.id = f.deck_id
      LEFT JOIN courses c ON c.id = dk.course_id
      WHERE f.front LIKE ?1 ${esc} OR f.back LIKE ?1 ${esc}
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'conversation', ac.id, ac.title, c.name, c.id, c.color,
             (SELECT substr(m.content, MAX(1, instr(lower(m.content), lower(?2)) - 40), 120)
              FROM ai_messages m WHERE m.conversation_id = ac.id AND m.content LIKE ?1 ${esc}
              LIMIT 1)
      FROM ai_conversations ac LEFT JOIN courses c ON c.id = ac.course_id
      WHERE ac.title LIKE ?1 ${esc}
         OR EXISTS (SELECT 1 FROM ai_messages m WHERE m.conversation_id = ac.id AND m.content LIKE ?1 ${esc})
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'concept', k.id, k.name,
             NULLIF(TRIM(COALESCE(${LEVEL_CASE}, '') || CASE WHEN mc.level IS NOT NULL AND co.name IS NOT NULL THEN ' · ' ELSE '' END || COALESCE(co.name, '')), ''),
             co.id, co.color, NULL
      FROM concepts k LEFT JOIN courses co ON co.id = k.course_id
      LEFT JOIN mastery_cache mc ON mc.concept_id = k.id
      WHERE k.name LIKE ?1 ${esc} OR k.description LIKE ?1 ${esc} OR k.domain LIKE ?1 ${esc}
      LIMIT ${PER_KIND_LIMIT}
    )
    UNION ALL SELECT * FROM (
      SELECT 'formula', fm.id, fm.name, NULLIF(TRIM(fm.domain || CASE WHEN fm.domain != '' AND co.name IS NOT NULL THEN ' · ' ELSE '' END || COALESCE(co.name, '')), ''),
             co.id, co.color, NULL
      FROM formulas fm LEFT JOIN courses co ON co.id = fm.course_id
      WHERE fm.name LIKE ?1 ${esc} OR fm.purpose LIKE ?1 ${esc} OR fm.domain LIKE ?1 ${esc} OR fm.expression LIKE ?1 ${esc}
      LIMIT ${PER_KIND_LIMIT}
    )`;

  return db.getAllAsync<SearchResult>(sql, [p, query]);
}
