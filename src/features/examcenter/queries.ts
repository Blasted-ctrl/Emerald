import { coursesRepo } from '@/database/repositories/courses';
import { documentsRepo } from '@/database/repositories/documents';
import { eventsRepo } from '@/database/repositories/events';
import { examPlansRepo, type ScopeRow } from '@/database/repositories/examPlans';
import { examsRepo } from '@/database/repositories/exams';
import { practiceRepo } from '@/database/repositories/practice';
import { syllabusRepo } from '@/database/repositories/syllabus';
import type { SqlDatabase } from '@/database/types';
import { estimateConcept, nextChallenge, type NextChallenge } from '@/features/knowledge/model';
import { loadKnowledge, prerequisitesOf, type KnowledgeData } from '@/features/knowledge/queries';
import type { Table } from '@/stores/dataStore';
import type { ID, Topic } from '@/types/models';
import { calendarDaysBetween } from '@/utils/date';

import {
  computeReadiness,
  finalRevision,
  objectiveStages,
  prioritize,
  priorityMatrix,
  type Importance,
  type ObjectiveStages,
  type ScopeConcept,
} from './readiness';

export const EXAM_CENTER_TABLES: Table[] = ['exams', 'events', 'practice', 'knowledge', 'flashcards', 'topics', 'courses', 'documents', 'assignments'];

/**
 * The concepts an exam covers. With an explicit scope, concepts on the
 * chosen topics (with their importance); otherwise every concept of the
 * course. Topics in scope without a concept are included as untracked items
 * so the estimate does not quietly ignore them.
 */
export function buildScope(input: { courseId: ID; topics: readonly Topic[]; scope: readonly ScopeRow[]; knowledge: KnowledgeData; now: number }): ScopeConcept[] {
  const { knowledge, scope, now } = input;
  const explicit = scope.length > 0;
  const importanceByTopic = new Map<ID, Importance>(scope.map((s) => [s.topicId, s.importance]));
  const courseTopicIds = new Set(input.topics.map((t) => t.id));
  const inScope = explicit ? new Set(scope.map((s) => s.topicId).filter((id) => courseTopicIds.has(id))) : courseTopicIds;

  const concepts = knowledge.concepts.filter((c) => (c.topicId ? inScope.has(c.topicId) : !explicit && c.courseId === input.courseId));
  const items: ScopeConcept[] = concepts.map((c) => ({
    id: c.id,
    name: c.name,
    importance: (c.topicId ? importanceByTopic.get(c.topicId) : undefined) ?? 2,
    estimate: c.estimate,
    evidence: knowledge.evidenceByConcept.get(c.id) ?? [],
    openMistakes: c.openMistakeCount,
    weakPrerequisites: prerequisitesOf(knowledge, c.id)
      .filter((p) => p.estimate.pKnown != null && p.estimate.pKnown < 0.6)
      .map((p) => ({ id: p.id, name: p.name, pKnown: p.estimate.pKnown! })),
    untracked: false,
  }));
  const tracked = new Set(concepts.map((c) => c.topicId).filter(Boolean));
  for (const t of input.topics) {
    if (!inScope.has(t.id) || tracked.has(t.id)) continue;
    items.push({
      id: `topic:${t.id}`,
      name: t.name,
      importance: importanceByTopic.get(t.id) ?? 2,
      estimate: estimateConcept([], 0, now),
      evidence: [],
      openMistakes: 0,
      weakPrerequisites: [],
      untracked: true,
    });
  }
  return items;
}

export async function loadExamCenter(db: SqlDatabase, examId: ID, now: number) {
  const exam = await examsRepo.get(db, examId);
  if (!exam) return null;
  const [course, topics, plan, scope, knowledge, practice, sessions, documents, syllabus] = await Promise.all([
    coursesRepo.get(db, exam.courseId),
    coursesRepo.listTopics(db, exam.courseId),
    examPlansRepo.get(db, examId),
    examPlansRepo.listScope(db, examId),
    loadKnowledge(db, now),
    practiceRepo.list(db, { courseId: exam.courseId }),
    eventsRepo.listPlan(db, examId),
    documentsRepo.list(db, { courseId: exam.courseId }),
    syllabusRepo.latestForCourse(db, exam.courseId),
  ]);
  const items = buildScope({ courseId: exam.courseId, topics, scope, knowledge, now });
  const readiness = computeReadiness(items, now);
  const priorities = prioritize(items, now);
  const daysLeft = calendarDaysBetween(now, exam.startsAt);
  const scopeIds = new Set(items.map((i) => i.id));
  const mistakes = knowledge.mistakes.filter((m) => (m.status === 'suspected' || m.status === 'verified') && m.conceptIds.some((c) => scopeIds.has(c)));
  const challenges: { conceptId: ID; name: string; challenge: NextChallenge }[] = [];
  for (const p of priorities) {
    if (challenges.length >= 3) break;
    const c = knowledge.byId.get(p.conceptId);
    if (!c) continue;
    const prereqs = prerequisitesOf(knowledge, c.id).map((x) => ({ id: x.id, name: x.name, estimate: x.estimate }));
    challenges.push({ conceptId: c.id, name: c.name, challenge: nextChallenge(c, prereqs, now) });
  }
  const objectives: { id: ID; name: string; stages: ObjectiveStages }[] = items
    .filter((i) => !i.untracked)
    .map((i) => ({ id: i.id, name: i.name, stages: objectiveStages(i) }));
  const sourceDocs = documents.filter((d) => plan.sources.includes(d.id));
  return {
    exam,
    course,
    topics,
    plan,
    scope,
    items,
    readiness,
    priorities,
    matrix: priorityMatrix(items),
    daysLeft,
    mistakes,
    challenges,
    objectives,
    finalSteps: finalRevision(daysLeft, priorities, mistakes.length),
    practice,
    sessions,
    documents,
    sourceDocs,
    syllabus,
    untrackedTopics: items.filter((i) => i.untracked).length,
  };
}

export type ExamCenterData = NonNullable<Awaited<ReturnType<typeof loadExamCenter>>>;
