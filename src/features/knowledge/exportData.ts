import type { Concept, ConceptEdge, Mistake } from '@/database/repositories/knowledge';

import {
  BKT_PRIORS,
  MASTERED_MIN_P,
  MAX_HELP_SHARE,
  MODEL_VERSION,
  PROFICIENT_MIN_P,
  RECENCY_DAYS,
  RETENTION_DAYS,
  SUCCESS_THRESHOLD,
  type Evidence,
} from './model';
import type { ConceptView } from './queries';

const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());

/**
 * The learning-data export. Original records (what happened, what was
 * written down) and derived estimates (what the model concluded) are kept in
 * separate sections, so the estimates can be discarded or recomputed.
 */
export function buildLearningExport(
  records: { concepts: Concept[]; edges: ConceptEdge[]; evidence: Evidence[]; mistakes: Mistake[] },
  estimates: readonly ConceptView[],
  now: number,
) {
  return {
    format: 'emerald-learning-data',
    version: 1,
    exportedAt: iso(now),
    note: 'records are the original data. estimates are derived from records.evidence by the model described in model and can be recomputed at any time.',
    model: {
      version: MODEL_VERSION,
      method: 'Bayesian Knowledge Tracing per concept; uncertainty from a recency-weighted Beta over outcomes; levels from explicit evidence rules.',
      priors: { ...BKT_PRIORS },
      successThreshold: SUCCESS_THRESHOLD,
      retentionDays: RETENTION_DAYS,
      recencyDays: RECENCY_DAYS,
      proficientMinPKnown: PROFICIENT_MIN_P,
      masteredMinPKnown: MASTERED_MIN_P,
      maxHelpShare: MAX_HELP_SHARE,
    },
    records: {
      concepts: records.concepts.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        domain: c.domain,
        courseId: c.courseId,
        course: c.courseName,
        topicId: c.topicId,
        topic: c.topicName,
        createdAt: iso(c.createdAt),
        updatedAt: iso(c.updatedAt),
      })),
      connections: records.edges.map((e) => ({
        id: e.id,
        from: e.fromId,
        to: e.toId,
        type: e.type,
        explanation: e.explanation,
        evidence: e.evidence,
        confidence: e.confidence,
        origin: e.origin,
        status: e.status,
        references: e.references,
        createdAt: iso(e.createdAt),
      })),
      evidence: records.evidence.map((e) => ({
        id: e.id,
        conceptId: e.conceptId,
        source: e.sourceKind,
        sourceId: e.sourceId,
        occurredAt: iso(e.occurredAt),
        outcome: e.outcome,
        independent: e.independent,
        hintsUsed: e.hintsUsed,
        kind: e.kind,
        difficulty: e.difficulty,
        confidence: e.confidence,
        delayDays: e.delayDays,
        notes: e.notes,
      })),
      mistakes: records.mistakes.map((m) => ({
        id: m.id,
        status: m.status,
        errorType: m.errorType,
        problem: m.problem,
        attempt: m.attempt,
        incorrectStep: m.incorrectStep,
        correctReasoning: m.correctReasoning,
        suspectedCause: m.suspectedCause,
        conceptIds: m.conceptIds,
        courseId: m.courseId,
        sources: m.sources,
        occurredAt: iso(m.occurredAt),
        nextReviewAt: iso(m.nextReviewAt),
        reassessments: m.reassessments.map((r) => ({ ...r, at: iso(r.at) })),
        resolvedAt: iso(m.resolvedAt),
        resolutionEvidenceId: m.resolutionEvidenceId,
      })),
    },
    estimates: estimates.map((c) => ({
      conceptId: c.id,
      level: c.estimate.level,
      reason: c.estimate.reason,
      pKnown: c.estimate.pKnown,
      uncertainty: Math.round(c.estimate.uncertainty * 1000) / 1000,
      evidenceCount: c.estimate.evidenceCount,
      exposure: c.estimate.exposure,
      lastEvidenceAt: iso(c.estimate.lastEvidenceAt),
    })),
  };
}
