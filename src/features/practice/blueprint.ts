import { ASSESSMENT_FORMATS, ASSESSMENT_HINTS, ASSESSMENT_LABELS, isAssessmentType, type AssessmentType } from './assessment';
import { QUESTION_TYPE_LABELS, QUESTION_TYPES, type Difficulty, type Question, type QuestionType } from './model';

/**
 * An assessment blueprint: an editable recipe for a practice exam. Each
 * section asks for a number of questions of one assessment type in one
 * answer format, with points, difficulty and optional topics.
 *
 * Blueprints are versioned plain JSON so they can be stored, copied onto an
 * exam as a snapshot and validated without trusting their source.
 */

export const BLUEPRINT_VERSION = 1;
export const MAX_SECTIONS = 12;
export const MAX_SECTION_COUNT = 20;
export const MAX_BLUEPRINT_QUESTIONS = 40;
export const MAX_SECTION_POINTS = 20;

export type BlueprintSection = {
  assessment: AssessmentType;
  format: QuestionType;
  count: number;
  /** Points per question. */
  points: number;
  difficulty: Difficulty;
  /** Topics to draw from; empty means any topic in scope. */
  topics: string[];
};

export type BlueprintSpec = {
  version: typeof BLUEPRINT_VERSION;
  sections: BlueprintSection[];
  timeLimitMinutes: number | null;
};

export type Blueprint = {
  id: string;
  courseId: string | null;
  name: string;
  description: string;
  spec: BlueprintSpec;
  createdAt: number;
  updatedAt: number;
};

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'mixed'];

export function emptySection(assessment: AssessmentType = 'explain'): BlueprintSection {
  return { assessment, format: ASSESSMENT_FORMATS[assessment][0]!, count: 2, points: 2, difficulty: 'medium', topics: [] };
}

export function sectionProblem(s: BlueprintSection, index: number): string | null {
  const at = `Section ${index + 1}`;
  if (!isAssessmentType(s.assessment)) return `${at}: choose an assessment type`;
  if (!(QUESTION_TYPES as readonly string[]).includes(s.format)) return `${at}: choose an answer format`;
  if (!Number.isInteger(s.count) || s.count < 1 || s.count > MAX_SECTION_COUNT) return `${at}: 1 to ${MAX_SECTION_COUNT} questions`;
  if (!Number.isFinite(s.points) || s.points <= 0 || s.points > MAX_SECTION_POINTS) return `${at}: points must be above 0 and at most ${MAX_SECTION_POINTS}`;
  if (!DIFFICULTIES.includes(s.difficulty)) return `${at}: choose a difficulty`;
  if (s.topics.some((t) => t.trim().length > 80)) return `${at}: keep topics under 80 characters`;
  if (s.assessment === 'proof' && s.format !== 'handwritten' && s.format !== 'short_answer') return `${at}: a proof needs a handwritten or written answer`;
  if (s.format === 'true_false' && !['recall', 'predict', 'spot_error', 'interpret_graph'].includes(s.assessment)) {
    return `${at}: true or false cannot show ${ASSESSMENT_LABELS[s.assessment].toLowerCase()}; pick another format`;
  }
  return null;
}

/** Returns the first problem, or null when the blueprint can be saved and used. */
export function validateBlueprint(input: { name: string; description: string; spec: BlueprintSpec }): string | null {
  const name = input.name.trim();
  if (!name) return 'Give the blueprint a name';
  if (name.length > 120) return 'Keep the name under 120 characters';
  if (input.description.length > 1000) return 'Keep the description under 1,000 characters';
  const { sections, timeLimitMinutes } = input.spec;
  if (!sections.length) return 'Add at least one section';
  if (sections.length > MAX_SECTIONS) return `Use at most ${MAX_SECTIONS} sections`;
  for (const [i, s] of sections.entries()) {
    const p = sectionProblem(s, i);
    if (p) return p;
  }
  const total = blueprintQuestionCount(input.spec);
  if (total > MAX_BLUEPRINT_QUESTIONS) return `At most ${MAX_BLUEPRINT_QUESTIONS} questions in total (now ${total})`;
  if (timeLimitMinutes != null && (!Number.isInteger(timeLimitMinutes) || timeLimitMinutes < 1 || timeLimitMinutes > 600)) {
    return 'The time limit must be 1 to 600 minutes';
  }
  return null;
}

export function blueprintQuestionCount(spec: Pick<BlueprintSpec, 'sections'>): number {
  return spec.sections.reduce((n, s) => n + s.count, 0);
}

export function blueprintPoints(spec: Pick<BlueprintSpec, 'sections'>): number {
  return spec.sections.reduce((n, s) => n + s.count * s.points, 0);
}

/** Trims topics, drops empty ones and rounds points to halves. */
export function cleanSpec(spec: BlueprintSpec): BlueprintSpec {
  return {
    version: BLUEPRINT_VERSION,
    timeLimitMinutes: spec.timeLimitMinutes,
    sections: spec.sections.map((s) => ({
      ...s,
      points: Math.round(s.points * 2) / 2,
      topics: [...new Set(s.topics.map((t) => t.trim()).filter(Boolean))],
    })),
  };
}

/**
 * Reads stored JSON. Unknown or broken sections are dropped rather than
 * thrown, so one bad row never breaks a list; returns null when nothing
 * usable is left.
 */
export function parseSpec(raw: string | null | undefined): BlueprintSpec | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const list = Array.isArray(o.sections) ? o.sections : [];
  const sections: BlueprintSection[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const section: BlueprintSection = {
      assessment: s.assessment as AssessmentType,
      format: s.format as QuestionType,
      count: typeof s.count === 'number' ? s.count : NaN,
      points: typeof s.points === 'number' ? s.points : NaN,
      difficulty: (DIFFICULTIES as readonly unknown[]).includes(s.difficulty) ? (s.difficulty as Difficulty) : 'mixed',
      topics: Array.isArray(s.topics) ? s.topics.filter((t): t is string => typeof t === 'string') : [],
    };
    if (!sectionProblem(section, sections.length)) sections.push(section);
  }
  if (!sections.length) return null;
  const t = o.timeLimitMinutes;
  return {
    version: BLUEPRINT_VERSION,
    sections,
    timeLimitMinutes: typeof t === 'number' && Number.isInteger(t) && t >= 1 && t <= 600 ? t : null,
  };
}

/** Templates offered when creating a blueprint. Copied, never stored as built-ins. */
export const BLUEPRINT_TEMPLATES: readonly { name: string; description: string; spec: BlueprintSpec }[] = [
  {
    name: 'Conceptual check',
    description: 'Understanding before procedure: explain, compare, predict and spot the error.',
    spec: {
      version: BLUEPRINT_VERSION,
      timeLimitMinutes: null,
      sections: [
        { assessment: 'explain', format: 'short_answer', count: 2, points: 3, difficulty: 'medium', topics: [] },
        { assessment: 'compare', format: 'short_answer', count: 1, points: 3, difficulty: 'medium', topics: [] },
        { assessment: 'predict', format: 'multiple_choice', count: 2, points: 2, difficulty: 'medium', topics: [] },
        { assessment: 'spot_error', format: 'multiple_choice', count: 2, points: 2, difficulty: 'medium', topics: [] },
      ],
    },
  },
  {
    name: 'Problem-solving exam',
    description: 'Choose a method, then carry it out; ends with an unfamiliar problem.',
    spec: {
      version: BLUEPRINT_VERSION,
      timeLimitMinutes: 60,
      sections: [
        { assessment: 'strategy', format: 'multiple_choice', count: 3, points: 1, difficulty: 'mixed', topics: [] },
        { assessment: 'calculate', format: 'math', count: 4, points: 2, difficulty: 'mixed', topics: [] },
        { assessment: 'derive', format: 'handwritten', count: 1, points: 5, difficulty: 'hard', topics: [] },
        { assessment: 'unfamiliar', format: 'handwritten', count: 1, points: 5, difficulty: 'hard', topics: [] },
      ],
    },
  },
  {
    name: 'Quick recall',
    description: 'Short retrieval practice: definitions, facts and formulas.',
    spec: {
      version: BLUEPRINT_VERSION,
      timeLimitMinutes: 10,
      sections: [
        { assessment: 'recall', format: 'short_answer', count: 5, points: 1, difficulty: 'easy', topics: [] },
        { assessment: 'recall', format: 'multiple_choice', count: 5, points: 1, difficulty: 'mixed', topics: [] },
      ],
    },
  },
];

export type CoverageRow = {
  assessment: AssessmentType;
  format: QuestionType;
  wanted: number;
  have: number;
};

/**
 * How far an exam's questions match its blueprint: for each section, how
 * many questions with that assessment type and format exist. Questions are
 * matched to sections in order, each used once, so two sections of the same
 * kind are not both satisfied by one question.
 */
export function blueprintCoverage(spec: BlueprintSpec, questions: readonly Pick<Question, 'id' | 'assessment' | 'key'>[]): {
  rows: CoverageRow[];
  complete: boolean;
  extra: number;
} {
  const used = new Set<string>();
  const rows = spec.sections.map((s) => {
    let have = 0;
    for (const q of questions) {
      if (have >= s.count) break;
      if (used.has(q.id) || q.assessment !== s.assessment || q.key.type !== s.format) continue;
      used.add(q.id);
      have++;
    }
    return { assessment: s.assessment, format: s.format, wanted: s.count, have };
  });
  return { rows, complete: rows.every((r) => r.have >= r.wanted), extra: questions.length - used.size };
}

/** Counts questions by assessment type ("not set" for older questions). */
export function assessmentMix(questions: readonly Pick<Question, 'assessment'>[]): { assessment: AssessmentType | null; count: number }[] {
  const counts = new Map<AssessmentType | null, number>();
  for (const q of questions) counts.set(q.assessment ?? null, (counts.get(q.assessment ?? null) ?? 0) + 1);
  return [...counts.entries()].map(([assessment, count]) => ({ assessment, count })).sort((a, b) => b.count - a.count);
}

/** Prompt lines that tell the generator exactly what each section needs. */
export function blueprintInstructions(spec: BlueprintSpec): string[] {
  return spec.sections.map((s, i) => {
    const topics = s.topics.length ? ` on ${s.topics.join(', ')}` : '';
    const difficulty = s.difficulty === 'mixed' ? 'mixed difficulty' : `${s.difficulty} difficulty`;
    return `Section ${i + 1}: exactly ${s.count} question${s.count === 1 ? '' : 's'} with "assessment" = "${s.assessment}" (${ASSESSMENT_LABELS[s.assessment]}: ${ASSESSMENT_HINTS[s.assessment]}), type ${s.format} (${QUESTION_TYPE_LABELS[s.format]}), ${s.points} points each, ${difficulty}${topics}.`;
  });
}

/**
 * Orders generated questions to follow the blueprint and keeps at most the
 * number each section asks for. Questions that fit no section are dropped
 * and counted, so a blueprint exam never silently drifts from its recipe.
 */
export function fitToBlueprint<Q extends { assessment?: AssessmentType | null; key: { type: QuestionType }; points: number }>(
  spec: BlueprintSpec,
  questions: readonly Q[],
): { questions: Q[]; dropped: number } {
  const used = new Set<number>();
  const out: Q[] = [];
  for (const s of spec.sections) {
    let have = 0;
    questions.forEach((q, i) => {
      if (have >= s.count || used.has(i) || q.assessment !== s.assessment || q.key.type !== s.format) return;
      used.add(i);
      have++;
      out.push({ ...q, points: s.points });
    });
  }
  return { questions: out, dropped: questions.length - out.length };
}
