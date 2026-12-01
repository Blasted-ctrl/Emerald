/**
 * Phase 3 and 4: AI tutor, spaced repetition and practice exams.
 *
 * - Flashcards keep the full FSRS memory state (FSRS-7 adds a fast stability
 *   and learning steps), and each review stores the scheduler's review log so
 *   a review can be undone exactly.
 * - Questions carry a free-text topic so weak topics can be tracked for exams
 *   that are not tied to a course, plus answer-checking details.
 * - Handwritten answers are saved as images next to the attempt.
 * - Every AI request records its token usage, whatever feature made it.
 * - Study guides are saved Markdown documents with the sources they used.
 */
export const migration003 = `
ALTER TABLE flashcards ADD COLUMN stability_fast REAL NOT NULL DEFAULT 0;
ALTER TABLE flashcards ADD COLUMN learning_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE flashcards ADD COLUMN schedule_status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE flashcards ADD COLUMN topic TEXT;

ALTER TABLE flashcard_reviews ADD COLUMN revlog TEXT;
ALTER TABLE flashcard_reviews ADD COLUMN previous TEXT;

ALTER TABLE practice_exams ADD COLUMN sources TEXT;

ALTER TABLE questions ADD COLUMN topic TEXT;
ALTER TABLE questions ADD COLUMN tolerance REAL;
ALTER TABLE questions ADD COLUMN language TEXT;

ALTER TABLE exam_attempts ADD COLUMN time_limit_minutes INTEGER;

ALTER TABLE attempt_answers ADD COLUMN response_image TEXT;
ALTER TABLE attempt_answers ADD COLUMN updated_at INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS idx_answers_unique ON attempt_answers(attempt_id, question_id);

ALTER TABLE ai_messages ADD COLUMN model TEXT;
ALTER TABLE ai_messages ADD COLUMN error TEXT;
ALTER TABLE ai_conversations ADD COLUMN archived_at INTEGER;
ALTER TABLE ai_conversations ADD COLUMN context TEXT;

CREATE TABLE IF NOT EXISTS ai_usage (
  id TEXT PRIMARY KEY NOT NULL,
  feature TEXT NOT NULL,
  model TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_time ON ai_usage(created_at);

CREATE TABLE IF NOT EXISTS study_guides (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  sources TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_guides_course ON study_guides(course_id);
`;
