import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import type { WeakTopic } from '@/database/repositories/practice';
import { requestJson } from '@/services/ai/client';
import { buildMaterial, CITATION_RULES, type MaterialItem } from '@/services/ai/material';
import { format } from '@/utils/date';

import type { Slot } from './slots';

export type PlannedSession = Slot & { title: string; focus: string };

type AiPlan = { summary: string; sessions: { index: number; title: string; focus: string }[] };

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'sessions'],
  properties: {
    summary: { type: 'string' },
    sessions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['index', 'title', 'focus'],
        properties: { index: { type: 'integer' }, title: { type: 'string' }, focus: { type: 'string' } },
      },
    },
  },
};

/**
 * Without AI: weakest topics first, interleaved so each gets revisited,
 * and the last session is always a timed practice run.
 */
export function fallbackSessions(slots: Slot[], examTitle: string, weak: WeakTopic[]): PlannedSession[] {
  const topics = weak.map((w) => w.topic);
  return slots.map((s, i) => {
    if (i === slots.length - 1 && slots.length > 1) {
      return { ...s, title: `Final review: ${examTitle}`, focus: 'Timed practice under exam conditions, then go over every mistake.' };
    }
    const topic = topics.length ? topics[i % topics.length] : null;
    if (topic) {
      return { ...s, title: `Review: ${topic}`, focus: `Re-learn ${topic}, then do practice questions on it (one of your weaker topics).` };
    }
    // No topic data: a first pass, then practice, then mixed review.
    // Progress through the sessions before the final review (0 = first, 1 = last).
    const stage = slots.length <= 2 ? i : i / (slots.length - 2);
    if (stage < 0.3) return { ...s, title: 'First pass through the material', focus: 'Work through the notes and slides once; write down every term, formula or step that is unclear.' };
    if (stage < 0.7) return { ...s, title: 'Practice problems', focus: 'Solve problems without looking at worked solutions first; revisit what you listed as unclear.' };
    return { ...s, title: 'Mixed review', focus: 'Mix questions from every part of the exam, and re-do the problems you got wrong before.' };
  });
}

/** Cleans the AI's answer: right number of sessions, sane lengths, defaults for gaps. */
export function mergeAiPlan(slots: Slot[], plan: AiPlan, fallback: PlannedSession[]): { sessions: PlannedSession[]; summary: string } {
  const byIndex = new Map<number, { title: string; focus: string }>();
  for (const s of plan.sessions) {
    if (Number.isInteger(s.index) && s.index >= 0 && s.index < slots.length && s.title.trim()) {
      byIndex.set(s.index, { title: s.title.trim().slice(0, 120), focus: s.focus.trim().slice(0, 600) });
    }
  }
  return {
    summary: plan.summary.trim().slice(0, 800),
    sessions: slots.map((slot, i) => ({ ...slot, ...(byIndex.get(i) ?? { title: fallback[i]!.title, focus: fallback[i]!.focus }) })),
  };
}

/** Asks the AI what each fixed session should cover. Times are never changed by the AI. */
export async function aiSessions(opts: {
  slots: Slot[];
  examTitle: string;
  examAt: number;
  courseName: string;
  weak: WeakTopic[];
  material: MaterialItem[];
  notes: string;
  signal?: AbortSignal;
}): Promise<{ sessions: PlannedSession[]; summary: string }> {
  const fallback = fallbackSessions(opts.slots, opts.examTitle, opts.weak);
  const { parts } = await buildMaterial(opts.material);
  const lines = [
    `Exam: ${opts.examTitle} (${opts.courseName}) on ${format.dateTime(opts.examAt)}.`,
    opts.notes.trim() ? `What the exam covers / notes from the student: ${opts.notes.trim()}` : null,
    opts.weak.length
      ? `Topic accuracy from the student's practice exams (weakest first): ${opts.weak.map((w) => `${w.topic} ${Math.round(w.accuracy * 100)}% of ${w.answered}`).join('; ')}.`
      : 'No practice exam results yet.',
    'Fixed study sessions (do not change the number, order or times):',
    ...opts.slots.map((s, i) => `${i}. ${format.dateTime(s.start)}, ${Math.round((s.end - s.start) / 60_000)} minutes`),
  ].filter(Boolean);
  const result = await requestJson<AiPlan>({
    model: 'standard',
    task: 'planning',
    reasoning: 'medium',
    instructions: [
      'You plan exam revision for a university student. For each fixed session, decide what to study.',
      'Principles: cover all examinable material at least once early; give weak topics more and earlier sessions; use spaced repetition (revisit topics after a few days); interleave topics; use active recall and practice problems rather than re-reading; make the last session a timed practice exam and review of mistakes.',
      'title: short (max 8 words), e.g. "Laplace transforms: inverse and partial fractions". focus: one or two sentences saying exactly what to do in that session.',
      'summary: two or three sentences explaining the plan\'s logic to the student.',
      CITATION_RULES,
    ].join('\n'),
    messages: [{ role: 'user', content: [...parts, { type: 'text', text: lines.join('\n') }] }],
    schema: { name: 'study_plan', schema: SCHEMA },
    signal: opts.signal,
  });
  await aiUsageRepo.record(db(), 'study_plan', result.model, result.usage);
  return mergeAiPlan(opts.slots, result.data, fallback);
}
