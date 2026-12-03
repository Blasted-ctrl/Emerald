import { settingsRepo } from '@/database/repositories/settings';
import { OBSERVATION_KIND_LABELS, type Observation } from '@/database/repositories/observations';
import type { SqlDatabase } from '@/database/types';

/**
 * How the student wants the tutor to work. Every choice maps to one written
 * instruction, shown on the Personalisation screen exactly as the tutor gets
 * it; nothing is inferred behind the student's back.
 */
export const PREFERENCES_VERSION = 1;

export const DOMAINS = ['math', 'ee', 'ce', 'cs', 'physics', 'everyday'] as const;
export type Domain = (typeof DOMAINS)[number];
export const DOMAIN_LABELS: Record<Domain, string> = {
  math: 'Mathematics',
  ee: 'Electrical engineering',
  ce: 'Computer engineering',
  cs: 'Computer science',
  physics: 'Physics',
  everyday: 'Everyday life',
};

export type TutorPreferences = {
  depth: 'brief' | 'standard' | 'thorough';
  rigor: 'intuitive' | 'balanced' | 'formal';
  approach: 'guided' | 'balanced' | 'direct';
  diagnostics: 'rarely' | 'sometimes' | 'often';
  examples: 'few' | 'some' | 'many';
  visuals: boolean;
  domains: Domain[];
  difficulty: 'gentler' | 'matched' | 'stretch';
  hints: 'on_request' | 'progressive';
  sessionMinutes: 15 | 30 | 45 | 60;
  useObservations: boolean;
};

export const DEFAULT_PREFERENCES: TutorPreferences = {
  depth: 'standard',
  rigor: 'balanced',
  approach: 'balanced',
  diagnostics: 'sometimes',
  examples: 'some',
  visuals: true,
  domains: [],
  difficulty: 'matched',
  hints: 'progressive',
  sessionMinutes: 30,
  useObservations: true,
};

type Choice<K extends keyof TutorPreferences> = {
  value: TutorPreferences[K];
  label: string;
  rule: string | null;
};

/** Options per preference with the exact instruction each adds. A null rule is the default behaviour. */
export const CHOICES = {
  depth: [
    {
      value: 'brief',
      label: 'Brief',
      rule: 'Keep explanations brief: the key idea and the essential steps, then offer to go deeper.',
    },
    { value: 'standard', label: 'Standard', rule: null },
    {
      value: 'thorough',
      label: 'Thorough',
      rule: 'Explain thoroughly: motivate each step, state assumptions and cover edge cases.',
    },
  ],
  rigor: [
    {
      value: 'intuitive',
      label: 'Intuition first',
      rule: 'Lead with intuition and pictures; keep formal statements light unless asked.',
    },
    { value: 'balanced', label: 'Balanced', rule: null },
    {
      value: 'formal',
      label: 'Formal',
      rule: 'Be mathematically rigorous: precise definitions, stated hypotheses and justified steps.',
    },
  ],
  approach: [
    {
      value: 'guided',
      label: 'Guide me',
      rule: 'Outside the guided modes, still prefer leading questions and let the learner take the next step before giving it.',
    },
    { value: 'balanced', label: 'Balanced', rule: null },
    {
      value: 'direct',
      label: 'Tell me',
      rule: 'Outside the guided modes, answer directly and then check understanding. Guided modes still withhold answers.',
    },
  ],
  diagnostics: [
    {
      value: 'rarely',
      label: 'Rarely',
      rule: 'Ask a check question only when an answer suggests a misunderstanding.',
    },
    { value: 'sometimes', label: 'Sometimes', rule: null },
    {
      value: 'often',
      label: 'Often',
      rule: 'End most answers with one short question that checks understanding.',
    },
  ],
  examples: [
    { value: 'few', label: 'Few', rule: 'Use examples sparingly; prefer the general statement.' },
    { value: 'some', label: 'Some', rule: null },
    {
      value: 'many',
      label: 'Many',
      rule: 'Use a worked example for each new idea, then a contrasting one.',
    },
  ],
  difficulty: [
    {
      value: 'gentler',
      label: 'Gentler',
      rule: 'Pitch practice slightly below the current level and build up in small steps.',
    },
    { value: 'matched', label: 'Matched', rule: null },
    {
      value: 'stretch',
      label: 'Stretch me',
      rule: 'Pitch practice slightly above the current level, with harder follow-ups once one is solved.',
    },
  ],
  hints: [
    {
      value: 'on_request',
      label: 'Only when I ask',
      rule: 'Give hints only when the learner asks for one.',
    },
    { value: 'progressive', label: 'Step by step', rule: null },
  ],
  sessionMinutes: [
    { value: 15, label: '15 min', rule: 'Practice sets should fit in about 15 minutes.' },
    { value: 30, label: '30 min', rule: null },
    { value: 45, label: '45 min', rule: 'Practice sets can run to about 45 minutes.' },
    { value: 60, label: '60 min', rule: 'Practice sets can run to about an hour.' },
  ],
} satisfies {
  [
    K in
      | 'depth'
      | 'rigor'
      | 'approach'
      | 'diagnostics'
      | 'examples'
      | 'difficulty'
      | 'hints'
      | 'sessionMinutes'
  ]: Choice<K>[];
};

type ChoiceKey = keyof typeof CHOICES;
const CHOICE_KEYS = Object.keys(CHOICES) as ChoiceKey[];

/** Reads stored preferences, keeping only known values. */
export function sanitizePreferences(v: unknown): TutorPreferences {
  const out: TutorPreferences = { ...DEFAULT_PREFERENCES, domains: [] };
  if (typeof v !== 'object' || v === null) return out;
  const s = v as Record<string, unknown>;
  for (const k of CHOICE_KEYS) {
    const ok = (CHOICES[k] as readonly { value: unknown }[]).some((c) => c.value === s[k]);
    if (ok) (out as Record<string, unknown>)[k] = s[k];
  }
  if (typeof s.visuals === 'boolean') out.visuals = s.visuals;
  if (typeof s.useObservations === 'boolean') out.useObservations = s.useObservations;
  if (Array.isArray(s.domains))
    out.domains = DOMAINS.filter((d) => (s.domains as unknown[]).includes(d));
  return out;
}

/** The instructions the preferences add, in a fixed order. Defaults add nothing. */
export function preferenceRules(p: TutorPreferences): string[] {
  const rules: string[] = [];
  for (const k of CHOICE_KEYS) {
    const c = (CHOICES[k] as readonly { value: unknown; rule: string | null }[]).find(
      (x) => x.value === p[k],
    );
    if (c?.rule) rules.push(c.rule);
  }
  if (!p.visuals) rules.push('Prefer words and equations to tables or suggested diagrams.');
  if (p.domains.length)
    rules.push(
      `Draw applications and examples from: ${p.domains.map((d) => DOMAIN_LABELS[d].toLowerCase()).join(', ')}.`,
    );
  return rules;
}

export const MAX_SHARED_OBSERVATIONS = 12;

/**
 * The personalisation block appended to the tutor's instructions: the
 * preference rules and the observations the student chose to share, as
 * plain statements. Returns null when there is nothing to add.
 */
export function personalisationBlock(
  p: TutorPreferences,
  observations: readonly Observation[],
  courseId?: string | null,
): string | null {
  const rules = preferenceRules(p);
  const shared = p.useObservations
    ? observations
        .filter((o) => o.shareWithTutor && (!o.courseId || !courseId || o.courseId === courseId))
        .slice(0, MAX_SHARED_OBSERVATIONS)
    : [];
  if (!rules.length && !shared.length) return null;
  const parts: string[] = [];
  if (rules.length)
    parts.push(
      `Learner preferences (set by the learner; the mode's rules come first if they conflict):\n${rules.map((r) => `- ${r}`).join('\n')}`,
    );
  if (shared.length) {
    parts.push(
      `Notes the learner has confirmed about their own learning. Use them to choose examples, pacing and what to check; do not mention them unless relevant, and never infer personality traits from them:\n${shared
        .map((o) => `- ${OBSERVATION_KIND_LABELS[o.kind]}: ${o.statement}`)
        .join('\n')}`,
    );
  }
  return parts.join('\n\n');
}

const KEY = 'tutorPreferences';

export async function loadPreferences(db: SqlDatabase): Promise<TutorPreferences> {
  return sanitizePreferences(await settingsRepo.getRaw<unknown>(db, KEY));
}

export async function savePreferences(db: SqlDatabase, p: TutorPreferences): Promise<void> {
  await settingsRepo.setRaw(db, KEY, { ...sanitizePreferences(p), version: PREFERENCES_VERSION });
}
