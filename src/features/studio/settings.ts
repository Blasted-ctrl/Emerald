/**
 * Generation settings shared by every Studio output. They are part of the
 * cache key, so they are normalised before hashing: two requests that differ
 * only in whitespace or an unknown value map to the same settings.
 */

export const DIFFICULTIES = ['intro', 'standard', 'advanced'] as const;
export const LENGTHS = ['short', 'medium', 'long'] as const;
export const EMPHASES = ['conceptual', 'balanced', 'procedural'] as const;
export const RIGORS = ['informal', 'standard', 'rigorous'] as const;
/** Audio formats from the Studio directive. Two voices only for the discussion. */
export const AUDIO_STYLES = ['lecture', 'discussion', 'review', 'exam_prep', 'guided_problem', 'refresher'] as const;

export type Difficulty = (typeof DIFFICULTIES)[number];
export type Length = (typeof LENGTHS)[number];
export type Emphasis = (typeof EMPHASES)[number];
export type Rigor = (typeof RIGORS)[number];
export type AudioStyle = (typeof AUDIO_STYLES)[number];

export type StudioSettings = {
  difficulty: Difficulty;
  length: Length;
  emphasis: Emphasis;
  rigor: Rigor;
  /** What the learner already knows, in their words (optional). */
  priorKnowledge: string;
  /** Only used by audio lessons. */
  audioStyle: AudioStyle;
};

export const DEFAULT_SETTINGS: StudioSettings = {
  difficulty: 'standard',
  length: 'medium',
  emphasis: 'balanced',
  rigor: 'standard',
  priorKnowledge: '',
  audioStyle: 'lecture',
};

export const MAX_PRIOR_KNOWLEDGE = 600;
export const MAX_TOPIC = 300;

export const DIFFICULTY_OPTIONS = [
  { value: 'intro', label: 'Introductory' },
  { value: 'standard', label: 'Standard' },
  { value: 'advanced', label: 'Advanced' },
] as const;
export const LENGTH_OPTIONS = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'long', label: 'Long' },
] as const;
export const EMPHASIS_OPTIONS = [
  { value: 'conceptual', label: 'Conceptual' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'procedural', label: 'Procedural' },
] as const;
export const RIGOR_OPTIONS = [
  { value: 'informal', label: 'Informal' },
  { value: 'standard', label: 'Standard' },
  { value: 'rigorous', label: 'Rigorous' },
] as const;
export const AUDIO_STYLE_OPTIONS: { value: AudioStyle; label: string; hint: string }[] = [
  { value: 'lecture', label: 'Lecture', hint: 'One teacher, structured like a class' },
  { value: 'discussion', label: 'Discussion', hint: 'Two voices: one explains, one asks' },
  { value: 'review', label: 'Short review', hint: 'A quick pass over what matters' },
  { value: 'exam_prep', label: 'Exam prep', hint: 'Likely questions and common traps' },
  { value: 'guided_problem', label: 'Guided problem', hint: 'One problem, paused for you to think' },
  { value: 'refresher', label: 'Prerequisite refresher', hint: 'What you need before the topic' },
];

const pick = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

/** Collapses whitespace and trims; used for every free-text input that feeds a cache key. */
export function normalizeText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function normalizeSettings(input: unknown): StudioSettings {
  const s = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof StudioSettings, unknown>>;
  return {
    difficulty: pick(DIFFICULTIES, s.difficulty, DEFAULT_SETTINGS.difficulty),
    length: pick(LENGTHS, s.length, DEFAULT_SETTINGS.length),
    emphasis: pick(EMPHASES, s.emphasis, DEFAULT_SETTINGS.emphasis),
    rigor: pick(RIGORS, s.rigor, DEFAULT_SETTINGS.rigor),
    priorKnowledge: normalizeText(s.priorKnowledge, MAX_PRIOR_KNOWLEDGE),
    audioStyle: pick(AUDIO_STYLES, s.audioStyle, DEFAULT_SETTINGS.audioStyle),
  };
}

/** The settings that matter for a kind; the rest are left out of the cache key. */
export function settingsForKind(kind: string, settings: StudioSettings): Partial<StudioSettings> {
  const { audioStyle, ...common } = settings;
  return kind === 'audio' ? { ...common, audioStyle } : common;
}

const LABEL = <T extends string>(options: readonly { value: T; label: string }[], v: T) => options.find((o) => o.value === v)?.label ?? v;

/** One short line for lists, e.g. "Standard · medium · conceptual". */
export function describeSettings(kind: string, s: StudioSettings): string {
  const parts = [LABEL(DIFFICULTY_OPTIONS, s.difficulty), LABEL(LENGTH_OPTIONS, s.length).toLowerCase(), LABEL(EMPHASIS_OPTIONS, s.emphasis).toLowerCase()];
  if (s.rigor !== 'standard') parts.push(LABEL(RIGOR_OPTIONS, s.rigor).toLowerCase());
  if (kind === 'audio') parts.unshift(LABEL(AUDIO_STYLE_OPTIONS, s.audioStyle));
  return parts.join(' · ');
}

/** The settings as prompt text. */
export function settingsPrompt(kind: string, s: StudioSettings): string {
  const lines = [
    `Level: ${s.difficulty === 'intro' ? 'introductory (assume little background, define everything)' : s.difficulty === 'advanced' ? 'advanced (assume fluency with the basics, go deeper)' : 'standard university level'}.`,
    `Length: ${s.length}.`,
    `Emphasis: ${s.emphasis === 'conceptual' ? 'conceptual understanding (why and what it means) over procedure' : s.emphasis === 'procedural' ? 'procedures and methods (how to do it) with enough why to apply them correctly' : 'balance conceptual understanding and procedure'}.`,
    `Rigor: ${s.rigor === 'informal' ? 'informal and intuitive; skip proofs' : s.rigor === 'rigorous' ? 'rigorous: precise definitions, stated assumptions, derivations where they matter' : 'precise but readable'}.`,
  ];
  if (s.priorKnowledge) lines.push(`The learner says they already know: ${s.priorKnowledge}. Build on that and do not re-teach it at length.`);
  if (kind === 'audio') lines.push(`Audio format: ${AUDIO_STYLE_OPTIONS.find((o) => o.value === s.audioStyle)?.label ?? s.audioStyle}.`);
  return lines.join('\n');
}
