import type { SqlDatabase } from '../types';
import { flashcardsRepo } from './flashcards';

export type RecentItem = {
  kind: 'notebook' | 'document';
  id: string;
  title: string;
  openedAt: number;
  courseName: string | null;
  courseColor: string | null;
};

/**
 * Read-only queries over notebooks, documents and flashcards used by the
 * dashboard. The editors for these arrive in later phases; these queries are
 * already correct against the schema and return real (possibly empty) data.
 */
export const libraryRepo = {
  async recentlyOpened(db: SqlDatabase, limit = 6): Promise<RecentItem[]> {
    return db.getAllAsync<RecentItem>(
      `SELECT * FROM (
         SELECT 'notebook' AS kind, n.id, n.title, n.last_opened_at AS openedAt,
                c.name AS courseName, c.color AS courseColor
         FROM notebooks n LEFT JOIN courses c ON c.id = n.course_id
         WHERE n.last_opened_at IS NOT NULL AND n.archived_at IS NULL AND n.deleted_at IS NULL
         UNION ALL
         SELECT 'document' AS kind, d.id, d.title, d.last_opened_at AS openedAt,
                c.name AS courseName, c.color AS courseColor
         FROM documents d LEFT JOIN courses c ON c.id = d.course_id
         WHERE d.last_opened_at IS NOT NULL AND d.deleted_at IS NULL
       ) ORDER BY openedAt DESC LIMIT ?`,
      [limit],
    );
  },

  /** Cards ready to study now, by the same rules as the study queue (daily new-card limit applied). */
  async flashcardsDue(db: SqlDatabase, now = Date.now()): Promise<number> {
    return (await flashcardsRepo.dueCount(db, null, now)).total;
  },

  async counts(db: SqlDatabase) {
    const row = await db.getFirstAsync<{
      notebooks: number;
      documents: number;
      cards: number;
      practiceExams: number;
      conversations: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM notebooks WHERE archived_at IS NULL AND deleted_at IS NULL) AS notebooks,
        (SELECT COUNT(*) FROM documents WHERE deleted_at IS NULL) AS documents,
        (SELECT COUNT(*) FROM flashcards) AS cards,
        (SELECT COUNT(*) FROM practice_exams) AS practiceExams,
        (SELECT COUNT(*) FROM ai_conversations) AS conversations`,
    );
    return row!;
  },

  async countsForCourse(db: SqlDatabase, courseId: string) {
    const row = await db.getFirstAsync<{
      notebooks: number;
      documents: number;
      decks: number;
      practiceExams: number;
      conversations: number;
    }>(
      `SELECT
        (SELECT COUNT(*) FROM notebooks WHERE course_id = ?1 AND archived_at IS NULL AND deleted_at IS NULL) AS notebooks,
        (SELECT COUNT(*) FROM documents WHERE course_id = ?1 AND deleted_at IS NULL) AS documents,
        (SELECT COUNT(*) FROM flashcard_decks WHERE course_id = ?1) AS decks,
        (SELECT COUNT(*) FROM practice_exams WHERE course_id = ?1) AS practiceExams,
        (SELECT COUNT(*) FROM ai_conversations WHERE course_id = ?1) AS conversations`,
      [courseId],
    );
    return row!;
  },
};
