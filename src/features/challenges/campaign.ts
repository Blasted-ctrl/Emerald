import type { SqlDatabase } from '@/database/types';
import { DAY_MS } from '@/utils/date';

/**
 * A campaign is the run-up to one exam, split into stages with clear goals.
 * Each stage is read from records that already exist, so nothing has to be
 * ticked by hand and nothing is taken away: a stage that slips back (a new
 * open mistake, say) just shows as open again.
 */

export const CAMPAIGN_HORIZON_DAYS = 60;
export const FINAL_REVIEW_DAYS = 3;
export const STRONG_MOCK_SHARE = 0.8;

export type CampaignInput = {
  examId: string;
  title: string;
  courseName: string;
  courseColor: string | null;
  startsAt: number;
  /** Topics marked in scope for the exam (Exam Command Center). */
  scopedTopics: number;
  concepts: number;
  conceptsWithEvidence: number;
  submittedAttempts: number;
  /** Best submitted practice score as a share of the marks, if any. */
  bestShare: number | null;
  openMistakes: number;
  totalMistakes: number;
  lastRecallAt: number | null;
};

export type StageId = 'scope' | 'evidence' | 'practice' | 'mistakes' | 'mock' | 'final';

export type Stage = {
  id: StageId;
  title: string;
  /** What finishes the stage, or what is left. */
  detail: string;
  done: boolean;
  /** 0..1 for stages with partial progress. */
  progress: number;
  /** Not open yet (the final review opens shortly before the exam). */
  locked: boolean;
  href: string;
};

export type Campaign = { input: CampaignInput; stages: Stage[]; done: number; daysLeft: number };

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function buildCampaign(c: CampaignInput, now: number): Campaign {
  const center = `/exam-center?examId=${c.examId}`;
  const daysLeft = Math.max(0, Math.ceil((c.startsAt - now) / DAY_MS));
  const finalOpensAt = c.startsAt - FINAL_REVIEW_DAYS * DAY_MS;
  const finalOpen = now >= finalOpensAt;
  const stages: Stage[] = [
    {
      id: 'scope',
      title: 'Map what it covers',
      detail: c.scopedTopics || c.concepts ? `${c.scopedTopics ? `${c.scopedTopics} topics in scope` : `${c.concepts} concepts tracked`}` : 'Import the syllabus or add topics',
      done: c.scopedTopics > 0 || c.concepts > 0,
      progress: c.scopedTopics > 0 || c.concepts > 0 ? 1 : 0,
      locked: false,
      href: center,
    },
    {
      id: 'evidence',
      title: 'Show something on every concept',
      detail: c.concepts ? `${c.conceptsWithEvidence} of ${c.concepts} concepts have evidence` : 'No concepts tracked for this course yet',
      done: c.concepts > 0 && c.conceptsWithEvidence >= c.concepts,
      progress: c.concepts ? c.conceptsWithEvidence / c.concepts : 0,
      locked: false,
      href: '/knowledge',
    },
    {
      id: 'practice',
      title: 'Sit a practice exam',
      detail: c.submittedAttempts ? `${c.submittedAttempts} submitted` : 'Write one or generate one from your material',
      done: c.submittedAttempts > 0,
      progress: c.submittedAttempts > 0 ? 1 : 0,
      locked: false,
      href: '/exams',
    },
    {
      id: 'mistakes',
      title: 'Close open mistakes',
      detail: c.openMistakes ? `${c.openMistakes} still open` : c.totalMistakes ? 'All resolved' : 'None logged',
      done: c.openMistakes === 0,
      progress: c.totalMistakes ? 1 - c.openMistakes / c.totalMistakes : 1,
      locked: false,
      href: '/knowledge?view=mistakes',
    },
    {
      id: 'mock',
      title: `Score ${pct(STRONG_MOCK_SHARE)} on a practice exam`,
      detail: c.bestShare == null ? 'No submitted attempt yet' : `Best so far ${pct(c.bestShare)}`,
      done: c.bestShare != null && c.bestShare >= STRONG_MOCK_SHARE,
      progress: c.bestShare == null ? 0 : Math.min(1, c.bestShare / STRONG_MOCK_SHARE),
      locked: false,
      href: '/exams',
    },
    {
      id: 'final',
      title: 'Final recall',
      detail: finalOpen
        ? c.lastRecallAt != null && c.lastRecallAt >= finalOpensAt
          ? 'Done in the last days before the exam'
          : 'Review flashcards or covered notes once more'
        : `Opens ${FINAL_REVIEW_DAYS} days before the exam`,
      done: finalOpen && c.lastRecallAt != null && c.lastRecallAt >= finalOpensAt,
      progress: finalOpen && c.lastRecallAt != null && c.lastRecallAt >= finalOpensAt ? 1 : 0,
      locked: !finalOpen,
      href: '/flashcards',
    },
  ];
  return { input: c, stages, done: stages.filter((s) => s.done).length, daysLeft };
}

/**
 * The latest recall practice in a course: a flashcard review in one of its
 * decks, a review of a covered note in one of its notebooks, or recall
 * evidence on one of its concepts. Covers keep their last review inside their
 * stored schedule, so those are read here rather than in SQL.
 */
async function lastRecall(db: SqlDatabase, courseId: string): Promise<number | null> {
  const [evidence, cards, covers] = await Promise.all([
    db.getFirstAsync<{ at: number | null }>(
      `SELECT MAX(le.occurred_at) AS at FROM learning_evidence le JOIN concepts k ON k.id = le.concept_id
       WHERE k.course_id = ? AND le.kind = 'recall'`,
      [courseId],
    ),
    db.getFirstAsync<{ at: number | null }>(
      `SELECT MAX(r.reviewed_at) AS at FROM flashcard_reviews r
       JOIN flashcards f ON f.id = r.card_id JOIN flashcard_decks d ON d.id = f.deck_id
       WHERE d.course_id = ?`,
      [courseId],
    ),
    db.getAllAsync<{ srs: string }>(
      `SELECT rc.srs FROM recall_covers rc JOIN notebooks n ON n.id = rc.notebook_id
       WHERE n.course_id = ? AND rc.reviews > 0`,
      [courseId],
    ),
  ]);
  let at: number | null = Math.max(evidence?.at ?? -1, cards?.at ?? -1);
  for (const c of covers) {
    try {
      const last = (JSON.parse(c.srs) as { lastReviewAt?: unknown }).lastReviewAt;
      if (typeof last === 'number' && last > at) at = last;
    } catch {
      // A damaged schedule is skipped.
    }
  }
  return at >= 0 ? at : null;
}

/** Upcoming exams within the horizon, each with what its campaign needs. */
export async function loadCampaignInputs(db: SqlDatabase, now: number): Promise<CampaignInput[]> {
  const exams = await db.getAllAsync<{ id: string; title: string; starts_at: number; course_id: string; c_name: string; c_color: string | null }>(
    `SELECT e.id, e.title, e.starts_at, e.course_id, c.name AS c_name, c.color AS c_color
     FROM exams e JOIN courses c ON c.id = e.course_id
     WHERE e.starts_at > ? AND e.starts_at <= ? ORDER BY e.starts_at`,
    [now, now + CAMPAIGN_HORIZON_DAYS * DAY_MS],
  );
  const out: CampaignInput[] = [];
  for (const e of exams) {
    const [scoped, concepts, attempts, mistakes, recall] = await Promise.all([
      db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM exam_topics WHERE exam_id = ?', [e.id]),
      db.getFirstAsync<{ n: number; seen: number }>(
        `SELECT COUNT(*) AS n,
                COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM learning_evidence le WHERE le.concept_id = k.id) THEN 1 ELSE 0 END), 0) AS seen
         FROM concepts k WHERE k.course_id = ?`,
        [e.course_id],
      ),
      db.getFirstAsync<{ n: number; best: number | null }>(
        `SELECT COUNT(*) AS n, MAX(a.score * 1.0 / a.max_score) AS best
         FROM exam_attempts a JOIN practice_exams p ON p.id = a.exam_id
         WHERE p.course_id = ? AND a.submitted_at IS NOT NULL AND a.max_score > 0`,
        [e.course_id],
      ),
      db.getFirstAsync<{ open: number; total: number }>(
        `SELECT COALESCE(SUM(CASE WHEN status IN ('suspected', 'verified') THEN 1 ELSE 0 END), 0) AS open,
                COALESCE(SUM(CASE WHEN status != 'rejected' THEN 1 ELSE 0 END), 0) AS total
         FROM mistakes WHERE course_id = ?`,
        [e.course_id],
      ),
      lastRecall(db, e.course_id),
    ]);
    out.push({
      examId: e.id,
      title: e.title,
      courseName: e.c_name,
      courseColor: e.c_color,
      startsAt: e.starts_at,
      scopedTopics: scoped?.n ?? 0,
      concepts: concepts?.n ?? 0,
      conceptsWithEvidence: concepts?.seen ?? 0,
      submittedAttempts: attempts?.n ?? 0,
      bestShare: attempts?.best ?? null,
      openMistakes: mistakes?.open ?? 0,
      totalMistakes: mistakes?.total ?? 0,
      lastRecallAt: recall,
    });
  }
  return out;
}
