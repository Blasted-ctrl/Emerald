import { coursesRepo } from '@/database/repositories/courses';
import { knowledgeRepo, type Concept, type ConceptEdge, type MasteryCacheRow, type Mistake } from '@/database/repositories/knowledge';
import type { SqlDatabase } from '@/database/types';
import type { Table } from '@/stores/dataStore';
import type { Course, ID } from '@/types/models';

import { calibrate, estimateConcept, MODEL_VERSION, type Calibration, type ConceptEstimate, type Evidence } from './model';

export type ConceptView = Concept & {
  estimate: ConceptEstimate;
  mistakeCount: number;
  openMistakeCount: number;
};

export type KnowledgeData = {
  concepts: ConceptView[];
  byId: Map<ID, ConceptView>;
  edges: ConceptEdge[];
  evidenceByConcept: Map<ID, Evidence[]>;
  mistakes: Mistake[];
  courses: Course[];
  calibration: Calibration;
  evidenceTotal: number;
  pendingTopics: Awaited<ReturnType<typeof knowledgeRepo.topicsWithoutConcepts>>;
};

/** Tables whose changes can move an estimate. */
export const KNOWLEDGE_TABLES: Table[] = ['knowledge', 'flashcards', 'practice', 'topics', 'courses', 'assignments'];

const OPEN = new Set(['suspected', 'verified']);

/** Pure assembly of the screen's data from stored records. */
export function assembleKnowledge(input: {
  concepts: Concept[];
  edges: ConceptEdge[];
  evidence: Evidence[];
  mistakes: Mistake[];
  exposure: Map<ID, number>;
  courses: Course[];
  pendingTopics: KnowledgeData['pendingTopics'];
  now: number;
}): KnowledgeData {
  const evidenceByConcept = new Map<ID, Evidence[]>();
  for (const e of input.evidence) {
    const list = evidenceByConcept.get(e.conceptId);
    if (list) list.push(e);
    else evidenceByConcept.set(e.conceptId, [e]);
  }
  const mistakeCounts = new Map<ID, { all: number; open: number }>();
  for (const m of input.mistakes) {
    for (const c of m.conceptIds) {
      const n = mistakeCounts.get(c) ?? { all: 0, open: 0 };
      n.all++;
      if (OPEN.has(m.status)) n.open++;
      mistakeCounts.set(c, n);
    }
  }
  const concepts = input.concepts.map((c) => ({
    ...c,
    estimate: estimateConcept(evidenceByConcept.get(c.id) ?? [], input.exposure.get(c.id) ?? 0, input.now),
    mistakeCount: mistakeCounts.get(c.id)?.all ?? 0,
    openMistakeCount: mistakeCounts.get(c.id)?.open ?? 0,
  }));
  return {
    concepts,
    byId: new Map(concepts.map((c) => [c.id, c])),
    edges: input.edges,
    evidenceByConcept,
    mistakes: input.mistakes,
    courses: input.courses,
    calibration: calibrate(input.evidence),
    evidenceTotal: input.evidence.length,
    pendingTopics: input.pendingTopics,
  };
}

export function cacheRows(concepts: readonly ConceptView[], now: number): MasteryCacheRow[] {
  return concepts.map((c) => ({
    conceptId: c.id,
    level: c.estimate.level,
    pKnown: c.estimate.pKnown,
    uncertainty: c.estimate.uncertainty,
    evidenceCount: c.estimate.evidenceCount,
    lastEvidenceAt: c.estimate.lastEvidenceAt,
    reason: c.estimate.reason,
    modelVersion: MODEL_VERSION,
    computedAt: now,
  }));
}

/** Whether the cache misses a change that matters (uncertainty drifts with time and is ignored). */
export function cacheIsStale(cached: readonly MasteryCacheRow[], fresh: readonly MasteryCacheRow[]): boolean {
  if (cached.length !== fresh.length) return true;
  const byId = new Map(cached.map((r) => [r.conceptId, r]));
  return fresh.some((f) => {
    const c = byId.get(f.conceptId);
    return (
      !c ||
      c.modelVersion !== f.modelVersion ||
      c.level !== f.level ||
      c.evidenceCount !== f.evidenceCount ||
      c.lastEvidenceAt !== f.lastEvidenceAt ||
      (c.pKnown == null) !== (f.pKnown == null) ||
      Math.abs((c.pKnown ?? 0) - (f.pKnown ?? 0)) > 0.005
    );
  });
}

/** Loads everything the Knowledge screen shows and refreshes the derived cache if it is out of date. */
export async function loadKnowledge(database: SqlDatabase, now: number): Promise<KnowledgeData> {
  const [concepts, edges, evidence, mistakes, exposure, courses, pendingTopics, cached] = await Promise.all([
    knowledgeRepo.listConcepts(database),
    knowledgeRepo.listEdges(database),
    knowledgeRepo.listEvidence(database),
    knowledgeRepo.listMistakes(database),
    knowledgeRepo.exposureCounts(database),
    coursesRepo.list(database, { includeArchived: true }),
    knowledgeRepo.topicsWithoutConcepts(database),
    knowledgeRepo.readMasteryCache(database),
  ]);
  const data = assembleKnowledge({ concepts, edges, evidence, mistakes, exposure, courses, pendingTopics, now });
  const fresh = cacheRows(data.concepts, now);
  if (cacheIsStale(cached, fresh)) await knowledgeRepo.writeMasteryCache(database, fresh).catch(() => undefined);
  return data;
}

/** Accepted prerequisites of a concept (edges "X prerequisite_of concept"). */
export function prerequisitesOf(data: KnowledgeData, conceptId: ID): ConceptView[] {
  return data.edges
    .filter((e) => e.type === 'prerequisite_of' && e.status === 'accepted' && e.toId === conceptId)
    .map((e) => data.byId.get(e.fromId))
    .filter((c): c is ConceptView => !!c);
}
