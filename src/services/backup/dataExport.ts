import type { SqlDatabase } from '@/database/types';

import { toCsv, type CsvValue } from './csv';

/**
 * "Export my data": a human-readable copy of what Emerald knows, for reading
 * in a spreadsheet or text editor or moving to another tool. It is not a
 * backup and cannot be restored; `.emerald` backups are for that.
 */
export type ExportFile = { name: string; text: string };

const iso = (ms: number | null | undefined): string => (ms == null ? '' : new Date(ms).toISOString());
const PRIORITY = ['low', 'normal', 'high'];

function parseJson(text: string | null): unknown {
  if (text == null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** File-name-safe slug, unique within `used`. */
export function uniqueSlug(title: string, used: Set<string>): string {
  const base =
    title
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 60) || 'untitled';
  let slug = base;
  for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
  used.add(slug);
  return slug;
}

async function tableExists(db: SqlDatabase, name: string): Promise<boolean> {
  return !!(await db.getFirstAsync("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [name]));
}

const README = (createdAt: number) => `Emerald data export
Created ${new Date(createdAt).toISOString()}

This is a readable copy of your Emerald data. It cannot be restored into
Emerald: use Settings > Backup and restore > "Back up now" for a complete
.emerald backup.

  courses.csv              your courses
  assignments.csv          assignments with due dates and status
  exams.csv                exam dates
  calendar_events.csv      calendar events
  study_sessions.csv       logged study time
  flashcards.csv           every card with its scheduling state and statistics
  flashcard_reviews.csv    every review you have done
  practice_exams.json      practice exams with questions, answer keys and attempts
  tutor/                   AI tutor conversations, one Markdown file each
  study-guides/            saved study guides as Markdown
  notes/                   each notebook as Markdown: typed text, bookmarks as
                           headings, pictures (in notes/assets/), links and
                           the pages that link to it
  graph/                   how notes, PDFs, web pages and concepts connect, as
                           graph.json and graph.graphml (opens in Gephi or yEd)

Dates are ISO 8601 in UTC. CSV files are UTF-8 and open in any spreadsheet app.

Not included here:
  - Handwriting in notebooks: open a notebook and use Export to save it as a
    PDF (the Markdown in notes/ only counts strokes).
  - Imported PDFs and their annotations: export an annotated PDF from the
    document, or make a .emerald backup, which contains the original files.
  - Handwritten exam answers appear as "[handwritten answer]".
`;

export async function buildDataExport(db: SqlDatabase, createdAt = Date.now()): Promise<ExportFile[]> {
  const files: ExportFile[] = [{ name: 'README.txt', text: README(createdAt) }];
  const csv = <T>(name: string, rows: T[], columns: { header: string; value: (row: T) => CsvValue }[]) =>
    files.push({ name, text: toCsv(rows, columns) });

  type Course = { name: string; code: string; professor: string; semester: string | null; color: string; archived_at: number | null; created_at: number };
  csv(
    'courses.csv',
    await db.getAllAsync<Course>(
      `SELECT c.name, c.code, c.professor, s.name AS semester, c.color, c.archived_at, c.created_at
       FROM courses c LEFT JOIN semesters s ON s.id = c.semester_id ORDER BY c.sort_order, c.name`,
    ),
    [
      { header: 'Name', value: (r) => r.name },
      { header: 'Code', value: (r) => r.code },
      { header: 'Professor', value: (r) => r.professor },
      { header: 'Semester', value: (r) => r.semester },
      { header: 'Colour', value: (r) => r.color },
      { header: 'Archived', value: (r) => iso(r.archived_at) },
      { header: 'Created', value: (r) => iso(r.created_at) },
    ],
  );

  type Assignment = { course: string; title: string; status: string; priority: number; due_at: number | null; completed_at: number | null; notes: string; created_at: number };
  csv(
    'assignments.csv',
    await db.getAllAsync<Assignment>(
      `SELECT c.name AS course, a.title, a.status, a.priority, a.due_at, a.completed_at, a.notes, a.created_at
       FROM assignments a JOIN courses c ON c.id = a.course_id ORDER BY a.due_at IS NULL, a.due_at, a.title`,
    ),
    [
      { header: 'Course', value: (r) => r.course },
      { header: 'Title', value: (r) => r.title },
      { header: 'Status', value: (r) => r.status.replace('_', ' ') },
      { header: 'Priority', value: (r) => PRIORITY[r.priority] ?? r.priority },
      { header: 'Due', value: (r) => iso(r.due_at) },
      { header: 'Completed', value: (r) => iso(r.completed_at) },
      { header: 'Notes', value: (r) => r.notes },
      { header: 'Created', value: (r) => iso(r.created_at) },
    ],
  );

  type Exam = { course: string; title: string; starts_at: number; duration_minutes: number | null; location: string; weight_percent: number | null; notes: string };
  csv(
    'exams.csv',
    await db.getAllAsync<Exam>(
      `SELECT c.name AS course, e.title, e.starts_at, e.duration_minutes, e.location, e.weight_percent, e.notes
       FROM exams e JOIN courses c ON c.id = e.course_id ORDER BY e.starts_at`,
    ),
    [
      { header: 'Course', value: (r) => r.course },
      { header: 'Title', value: (r) => r.title },
      { header: 'Starts', value: (r) => iso(r.starts_at) },
      { header: 'Duration (minutes)', value: (r) => r.duration_minutes },
      { header: 'Location', value: (r) => r.location },
      { header: 'Weight (%)', value: (r) => r.weight_percent },
      { header: 'Notes', value: (r) => r.notes },
    ],
  );

  type Event = { course: string | null; title: string; kind: string; starts_at: number; ends_at: number | null; all_day: number; recurrence: string | null; notes: string };
  csv(
    'calendar_events.csv',
    await db.getAllAsync<Event>(
      `SELECT c.name AS course, e.title, e.kind, e.starts_at, e.ends_at, e.all_day, e.recurrence, e.notes
       FROM calendar_events e LEFT JOIN courses c ON c.id = e.course_id ORDER BY e.starts_at`,
    ),
    [
      { header: 'Course', value: (r) => r.course },
      { header: 'Title', value: (r) => r.title },
      { header: 'Kind', value: (r) => r.kind },
      { header: 'Starts', value: (r) => iso(r.starts_at) },
      { header: 'Ends', value: (r) => iso(r.ends_at) },
      { header: 'All day', value: (r) => !!r.all_day },
      { header: 'Repeats', value: (r) => r.recurrence },
      { header: 'Notes', value: (r) => r.notes },
    ],
  );

  type Session = { course: string | null; kind: string; started_at: number; ended_at: number; duration_seconds: number; goal: string; completed: number; notes: string };
  csv(
    'study_sessions.csv',
    await db.getAllAsync<Session>(
      `SELECT c.name AS course, s.kind, s.started_at, s.ended_at, s.duration_seconds, s.goal, s.completed, s.notes
       FROM study_sessions s LEFT JOIN courses c ON c.id = s.course_id ORDER BY s.started_at`,
    ),
    [
      { header: 'Course', value: (r) => r.course },
      { header: 'Kind', value: (r) => r.kind },
      { header: 'Started', value: (r) => iso(r.started_at) },
      { header: 'Ended', value: (r) => iso(r.ended_at) },
      { header: 'Minutes', value: (r) => Math.round((r.duration_seconds / 60) * 10) / 10 },
      { header: 'Goal', value: (r) => r.goal },
      { header: 'Completed', value: (r) => !!r.completed },
      { header: 'Notes', value: (r) => r.notes },
    ],
  );

  type Card = {
    deck: string; course: string | null; front: string; back: string; topic: string | null; schedule_status: string; due_at: number;
    stability: number; difficulty: number; reps: number; lapses: number; last_review_at: number | null; suspended: number; created_at: number;
  };
  csv(
    'flashcards.csv',
    await db.getAllAsync<Card>(
      `SELECT d.name AS deck, c.name AS course, f.front, f.back, f.topic, f.schedule_status, f.due_at, f.stability,
              f.difficulty, f.reps, f.lapses, f.last_review_at, f.suspended, f.created_at
       FROM flashcards f JOIN flashcard_decks d ON d.id = f.deck_id LEFT JOIN courses c ON c.id = d.course_id
       ORDER BY d.name, f.created_at`,
    ),
    [
      { header: 'Deck', value: (r) => r.deck },
      { header: 'Course', value: (r) => r.course },
      { header: 'Front', value: (r) => r.front },
      { header: 'Back', value: (r) => r.back },
      { header: 'Topic', value: (r) => r.topic },
      { header: 'State', value: (r) => r.schedule_status },
      { header: 'Due', value: (r) => iso(r.due_at) },
      { header: 'Stability (days)', value: (r) => Math.round(r.stability * 100) / 100 },
      { header: 'Difficulty', value: (r) => Math.round(r.difficulty * 100) / 100 },
      { header: 'Reviews', value: (r) => r.reps },
      { header: 'Lapses', value: (r) => r.lapses },
      { header: 'Last review', value: (r) => iso(r.last_review_at) },
      { header: 'Suspended', value: (r) => !!r.suspended },
      { header: 'Created', value: (r) => iso(r.created_at) },
    ],
  );

  type Review = { deck: string; front: string; rating: number; reviewed_at: number; scheduled_days: number; duration_ms: number | null };
  const RATING = ['', 'again', 'hard', 'good', 'easy'];
  csv(
    'flashcard_reviews.csv',
    await db.getAllAsync<Review>(
      `SELECT d.name AS deck, f.front, r.rating, r.reviewed_at, r.scheduled_days, r.duration_ms
       FROM flashcard_reviews r JOIN flashcards f ON f.id = r.card_id JOIN flashcard_decks d ON d.id = f.deck_id
       ORDER BY r.reviewed_at`,
    ),
    [
      { header: 'Deck', value: (r) => r.deck },
      { header: 'Card front', value: (r) => r.front },
      { header: 'Rating', value: (r) => RATING[r.rating] ?? r.rating },
      { header: 'Reviewed', value: (r) => iso(r.reviewed_at) },
      { header: 'Next interval (days)', value: (r) => r.scheduled_days },
      { header: 'Seconds', value: (r) => (r.duration_ms == null ? null : Math.round(r.duration_ms / 100) / 10) },
    ],
  );

  files.push({ name: 'practice_exams.json', text: JSON.stringify(await practiceExams(db), null, 2) + '\n' });
  files.push(...(await tutorConversations(db)));
  if (await tableExists(db, 'study_guides')) files.push(...(await studyGuides(db)));
  return files;
}

async function practiceExams(db: SqlDatabase) {
  type ExamRow = { id: string; title: string; course: string | null; description: string; time_limit_minutes: number | null; difficulty: string | null; source: string; created_at: number };
  type QuestionRow = { id: string; position: number; type: string; prompt: string; options: string | null; answer: string | null; explanation: string; points: number; topic: string | null };
  type AttemptRow = { id: string; mode: string; started_at: number; submitted_at: number | null; score: number | null; max_score: number | null; duration_seconds: number | null };
  type AnswerRow = { question_id: string; response: string | null; is_correct: number | null; points_awarded: number | null; grader: string | null; feedback: string };
  const exams = await db.getAllAsync<ExamRow>(
    `SELECT e.id, e.title, c.name AS course, e.description, e.time_limit_minutes, e.difficulty, e.source, e.created_at
     FROM practice_exams e LEFT JOIN courses c ON c.id = e.course_id ORDER BY e.created_at`,
  );
  const out = [];
  for (const e of exams) {
    const questions = await db.getAllAsync<QuestionRow>(
      'SELECT id, position, type, prompt, options, answer, explanation, points, topic FROM questions WHERE exam_id = ? ORDER BY position',
      [e.id],
    );
    const number = new Map(questions.map((q, i) => [q.id, i + 1]));
    const handwritten = new Set(questions.filter((q) => q.type === 'handwritten').map((q) => q.id));
    const attempts = await db.getAllAsync<AttemptRow>(
      'SELECT id, mode, started_at, submitted_at, score, max_score, duration_seconds FROM exam_attempts WHERE exam_id = ? ORDER BY started_at',
      [e.id],
    );
    const attemptsOut = [];
    for (const a of attempts) {
      const answers = await db.getAllAsync<AnswerRow>(
        'SELECT question_id, response, is_correct, points_awarded, grader, feedback FROM attempt_answers WHERE attempt_id = ?',
        [a.id],
      );
      attemptsOut.push({
        mode: a.mode,
        startedAt: iso(a.started_at),
        submittedAt: iso(a.submitted_at) || null,
        score: a.score,
        maxScore: a.max_score,
        durationSeconds: a.duration_seconds,
        answers: answers
          .map((ans) => ({
            question: number.get(ans.question_id) ?? null,
            response: handwritten.has(ans.question_id) && ans.response ? '[handwritten answer]' : ans.response,
            correct: ans.is_correct == null ? null : !!ans.is_correct,
            points: ans.points_awarded,
            gradedBy: ans.grader,
            feedback: ans.feedback || null,
          }))
          .sort((x, y) => (x.question ?? 0) - (y.question ?? 0)),
      });
    }
    out.push({
      title: e.title,
      course: e.course,
      description: e.description || null,
      timeLimitMinutes: e.time_limit_minutes,
      difficulty: e.difficulty,
      source: e.source,
      created: iso(e.created_at),
      questions: questions.map((q, i) => ({
        number: i + 1,
        type: q.type,
        topic: q.topic,
        prompt: q.prompt,
        options: parseJson(q.options),
        answer: q.type === 'multiple_choice' || q.type === 'short_answer' ? parseJson(q.answer) : q.answer,
        explanation: q.explanation || null,
        points: q.points,
      })),
      attempts: attemptsOut,
    });
  }
  return out;
}

async function tutorConversations(db: SqlDatabase): Promise<ExportFile[]> {
  type Conv = { id: string; title: string; course: string | null; mode: string; created_at: number; updated_at: number };
  type Msg = { role: string; content: string; status: string; created_at: number };
  const convs = await db.getAllAsync<Conv>(
    `SELECT a.id, a.title, c.name AS course, a.mode, a.created_at, a.updated_at
     FROM ai_conversations a LEFT JOIN courses c ON c.id = a.course_id ORDER BY a.created_at`,
  );
  const used = new Set<string>();
  const files: ExportFile[] = [];
  for (const conv of convs) {
    const msgs = await db.getAllAsync<Msg>(
      "SELECT role, content, status, created_at FROM ai_messages WHERE conversation_id = ? AND role != 'system' ORDER BY created_at, rowid",
      [conv.id],
    );
    const lines = [`# ${conv.title || 'Conversation'}`, ''];
    const meta = [conv.course && `Course: ${conv.course}`, `Mode: ${conv.mode.replace('_', ' ')}`, `Started: ${iso(conv.created_at)}`].filter(Boolean);
    lines.push(meta.join(' · '), '');
    for (const m of msgs) {
      lines.push(`## ${m.role === 'user' ? 'You' : 'Tutor'} (${iso(m.created_at)})`, '');
      lines.push(m.content.trim() || (m.status === 'error' ? '_(no answer: the request failed)_' : '_(empty)_'), '');
    }
    const date = new Date(conv.created_at).toISOString().slice(0, 10);
    files.push({ name: `tutor/${date}-${uniqueSlug(conv.title, used)}.md`, text: lines.join('\n') });
  }
  return files;
}

async function studyGuides(db: SqlDatabase): Promise<ExportFile[]> {
  type Guide = { title: string; course: string | null; content: string; created_at: number };
  const guides = await db.getAllAsync<Guide>(
    `SELECT g.title, c.name AS course, g.content, g.created_at
     FROM study_guides g LEFT JOIN courses c ON c.id = g.course_id ORDER BY g.created_at`,
  );
  const used = new Set<string>();
  return guides.map((g) => {
    const header = [`# ${g.title}`, '', [g.course && `Course: ${g.course}`, `Created: ${iso(g.created_at)}`].filter(Boolean).join(' · '), '', ''];
    const body = g.content.trimStart().startsWith('# ') ? g.content : header.join('\n') + g.content;
    return { name: `study-guides/${uniqueSlug(g.title, used)}.md`, text: body.endsWith('\n') ? body : body + '\n' };
  });
}
