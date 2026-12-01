import { db } from '@/database/client';
import { coursesRepo } from '@/database/repositories/courses';
import { ALL_TABLES, mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import type { Course } from '@/types/models';

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * Confirms with an exact account of what is deleted and what is kept, then
 * deletes. Returns true when the course was deleted.
 */
export async function deleteCourseWithConfirm(course: Course): Promise<boolean> {
  try {
    const impact = await coursesRepo.deletionImpact(db(), course.id);
    const removed = [
      impact.meetings && plural(impact.meetings, 'weekly class'),
      impact.topics && plural(impact.topics, 'topic'),
      impact.assignments && plural(impact.assignments, 'assignment'),
      impact.exams && plural(impact.exams, 'exam date'),
    ].filter(Boolean) as string[];
    const kept = [
      impact.notebooks && plural(impact.notebooks, 'notebook'),
      impact.documents && plural(impact.documents, 'document'),
      impact.decks && plural(impact.decks, 'flashcard deck'),
      impact.practiceExams && plural(impact.practiceExams, 'practice exam'),
      impact.conversations && plural(impact.conversations, 'tutor conversation'),
      impact.studySessions && plural(impact.studySessions, 'logged study session'),
    ].filter(Boolean) as string[];

    const details: string[] = [];
    if (removed.length) details.push(`Deleted with it: ${removed.join(', ')}`);
    if (kept.length) details.push(`Kept as unfiled: ${kept.join(', ')}`);

    const ok = await confirm({
      title: `Delete ${course.name}?`,
      message: 'This cannot be undone. Archive the course instead if you only want to hide it.',
      details,
      confirmLabel: 'Delete course',
      destructive: true,
    });
    if (!ok) return false;
    await mutate(ALL_TABLES, () => coursesRepo.remove(db(), course.id));
    showToast({ message: `${course.name} deleted` });
    return true;
  } catch (e) {
    showError(e);
    return false;
  }
}

export async function setCourseArchived(course: Course, archived: boolean): Promise<void> {
  try {
    await mutate(['courses'], () => coursesRepo.setArchived(db(), course.id, archived));
    showToast({
      message: archived ? `${course.name} archived` : `${course.name} restored`,
      actionLabel: 'Undo',
      onAction: () => {
        mutate(['courses'], () => coursesRepo.setArchived(db(), course.id, !archived)).catch(showError);
      },
    });
  } catch (e) {
    showError(e);
  }
}
