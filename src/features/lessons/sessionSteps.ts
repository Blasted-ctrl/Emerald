import type { SqlDatabase } from '@/database/types';
import { lessonsRepo } from '@/database/repositories/lessons';

import { isComplete, resumeIndex, type Progress } from './progress';
import type { BlockType, LessonContent } from './schema';

/**
 * A lesson as a smart-session step: what is left of it, so the session can
 * offer its prediction, worked-example and conceptual-question blocks.
 */
export type LessonStep = {
  id: string;
  title: string;
  started: boolean;
  /** Types of the blocks still to do, in lesson order from where it resumes. */
  remaining: BlockType[];
};

/** What is left of a lesson from where it would resume; null when nothing is. */
export function lessonStep(lesson: { id: string; title: string }, content: LessonContent, progress: Pick<Progress, 'currentIndex' | 'state'> | null): LessonStep | null {
  const from = resumeIndex(content.blocks, progress);
  const remaining = content.blocks.slice(from).filter((b) => !isComplete(b, progress?.state[b.id])).map((b) => b.type);
  if (!remaining.length) return null;
  return { id: lesson.id, title: lesson.title, started: !!progress, remaining };
}

/** Lessons worth a session block: started ones first (most recent), then the newest not started. */
export async function loadLessonSteps(db: SqlDatabase, limit = 3): Promise<LessonStep[]> {
  const all = await lessonsRepo.list(db);
  const open = all.filter((l) => !l.progress?.completedAt);
  const ordered = [...open.filter((l) => l.progress), ...open.filter((l) => !l.progress).sort((a, b) => b.createdAt - a.createdAt)].slice(0, limit);
  const out: LessonStep[] = [];
  for (const l of ordered) {
    const [lesson, progress] = await Promise.all([lessonsRepo.get(db, l.id), lessonsRepo.getProgress(db, l.id)]);
    if (!lesson?.content) continue;
    const step = lessonStep(lesson, lesson.content, progress);
    if (step) out.push(step);
  }
  return out;
}
