import type { SqlDatabase } from '@/database/types';

export const T0 = Date.UTC(2026, 10, 2, 9, 30);

/**
 * Fills a migrated database with one of everything backups care about,
 * including file references in each form the app uses: a relative path
 * (documents.file_path), an absolute file URI (flashcard images) and a URI
 * inside JSON (message attachments).
 */
export async function seed(db: SqlDatabase, root: string, tag = 'A'): Promise<void> {
  const run = (sql: string, params: (string | number | null)[]) => db.runAsync(sql, params);
  await run('INSERT INTO courses (id, name, code, professor, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    'c1',
    `Linear Algebra ${tag}`,
    'MATH 221',
    'Dr. "Q", Smith',
    '#2E7D32',
    T0,
    T0,
  ]);
  await run('INSERT INTO assignments (id, course_id, title, notes, due_at, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    'a1',
    'c1',
    'Problem set 3, part 2',
    '=SUM(A1:A3)\nshow work',
    T0 + 86_400_000,
    2,
    T0,
    T0,
  ]);
  await run('INSERT INTO exams (id, course_id, title, starts_at, duration_minutes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    'e1',
    'c1',
    'Midterm',
    T0 + 10 * 86_400_000,
    90,
    T0,
    T0,
  ]);
  await run('INSERT INTO study_sessions (id, course_id, kind, started_at, ended_at, duration_seconds) VALUES (?, ?, ?, ?, ?, ?)', [
    's1',
    'c1',
    'pomodoro',
    T0,
    T0 + 1_500_000,
    1500,
  ]);
  await run(
    'INSERT INTO documents (id, course_id, title, file_name, file_path, mime_type, size_bytes, page_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ['d1', 'c1', 'Lecture 1', 'lecture1.pdf', 'documents/d1.pdf', 'application/pdf', 10, 3, T0, T0],
  );
  await run('INSERT INTO flashcard_decks (id, course_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['k1', 'c1', 'Eigenvalues', T0, T0]);
  await run('INSERT INTO flashcards (id, deck_id, front, back, front_image, due_at, reps, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    'f1',
    'k1',
    'What is an eigenvalue?',
    'λ with Av = λv, "nonzero" v',
    `${root}flashcard-images/img1.jpg`,
    T0,
    3,
    T0,
    T0,
  ]);
  await run('INSERT INTO ai_conversations (id, course_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
    'v1',
    'c1',
    'Diagonalization',
    'explain',
    T0,
    T0,
  ]);
  await run('INSERT INTO ai_messages (id, conversation_id, role, content, attachments, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    'm1',
    'v1',
    'user',
    'Explain diagonalization',
    JSON.stringify({ lines: ['Lecture 1, page 2'], image: `${root}flashcard-images/img1.jpg` }),
    'complete',
    T0,
  ]);
  await run('INSERT INTO ai_messages (id, conversation_id, role, content, status, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
    'm2',
    'v1',
    'assistant',
    'A matrix is **diagonalizable** when…',
    'complete',
    T0 + 1000,
  ]);
  await run('INSERT INTO study_guides (id, course_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
    'g1',
    'c1',
    'Midterm review',
    '## Key results\n\n- Spectral theorem\n',
    T0,
    T0,
  ]);
  await run('INSERT INTO practice_exams (id, course_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', ['p1', 'c1', 'Quiz 1', T0, T0]);
  await run('INSERT INTO questions (id, exam_id, position, type, prompt, options, answer, points) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    'q1',
    'p1',
    0,
    'multiple_choice',
    'det(I) = ?',
    JSON.stringify(['0', '1']),
    JSON.stringify([1]),
    1,
  ]);
  await run('INSERT INTO questions (id, exam_id, position, type, prompt, answer, points) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    'q2',
    'p1',
    1,
    'handwritten',
    'Prove it',
    'Use induction',
    2,
  ]);
  await run('INSERT INTO exam_attempts (id, exam_id, started_at, submitted_at, score, max_score) VALUES (?, ?, ?, ?, ?, ?)', [
    't1',
    'p1',
    T0,
    T0 + 60_000,
    2,
    3,
  ]);
  await run('INSERT INTO attempt_answers (id, attempt_id, question_id, response, is_correct, points_awarded, grader) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    'r1',
    't1',
    'q1',
    '[1]',
    1,
    1,
    'auto',
  ]);
  await run('INSERT INTO attempt_answers (id, attempt_id, question_id, response, is_correct, points_awarded, grader) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    'r2',
    't1',
    'q2',
    '{"v":1,"strokes":[]}',
    0,
    1,
    'ai',
  ]);
  await run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', ['displayName', JSON.stringify(`Student ${tag}`), T0]);
  await run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', ['ai.access_token', JSON.stringify('should-never-leave'), T0]);
}
