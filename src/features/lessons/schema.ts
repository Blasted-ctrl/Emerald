import { CATALOGUE } from '@/features/lab/catalogue';

/**
 * Interactive lesson schema, version 1.
 *
 * A lesson is an ordered list of blocks. Everything a student does with a
 * block runs on the device and is deterministic: choice and numeric answers
 * are marked by rule, text answers against a list of accepted answers, and
 * recall by the student's own rating after the reveal.
 *
 * `validateLesson` is the only way into the app for lesson content, whether it
 * was typed in the editor, read back from the database or written by the AI
 * server. It rejects anything it does not understand (unknown block types,
 * wrong field types, out-of-range indexes, unknown Lab experiments) and drops
 * properties it does not know, so stored lessons only ever hold this shape.
 */
export const LESSON_SCHEMA_VERSION = 1;

export const BLOCK_TYPES = ['explanation', 'worked_example', 'prediction', 'check', 'lab', 'recall', 'reflection'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export const BLOCK_LABELS: Record<BlockType, string> = {
  explanation: 'Explanation',
  worked_example: 'Worked example',
  prediction: 'Prediction',
  check: 'Check question',
  lab: 'Lab simulation',
  recall: 'Recall prompt',
  reflection: 'Reflection',
};

export const CHECK_FORMATS = ['choice', 'numeric', 'text'] as const;
export type CheckFormat = (typeof CHECK_FORMATS)[number];

export type ExplanationBlock = { id: string; type: 'explanation'; title: string; body: string };
export type WorkedExampleBlock = { id: string; type: 'worked_example'; problem: string; steps: string[]; answer: string };
/** Committed before the reveal. With options and a correct option it is marked; otherwise it is a free prediction. */
export type PredictionBlock = { id: string; type: 'prediction'; prompt: string; options: string[]; correctIndex: number | null; reveal: string };
export type CheckBlock = {
  id: string;
  type: 'check';
  question: string;
  format: CheckFormat;
  /** Choice format only: 2 to 6 options and the index of the right one. */
  options: string[];
  correctIndex: number | null;
  /** Numeric format: the expected value and an absolute tolerance. */
  answer: number | null;
  tolerance: number | null;
  unit: string;
  /** Text format: answers accepted after trimming, case and spacing are ignored. */
  accepted: string[];
  /** Shown after the answer, whichever way it went. */
  explanation: string;
  /** Shown only after a wrong answer: the likely misconception or a hint. */
  hint: string;
};
/** A simulation from the Lab catalogue, optionally a saved experiment of that kind. */
export type LabBlock = { id: string; type: 'lab'; entryId: string; savedId: string | null; prompt: string };
export type RecallBlock = { id: string; type: 'recall'; prompt: string; answer: string };
export type ReflectionBlock = { id: string; type: 'reflection'; prompt: string };

export type LessonBlock = ExplanationBlock | WorkedExampleBlock | PredictionBlock | CheckBlock | LabBlock | RecallBlock | ReflectionBlock;

export type LessonContent = { version: typeof LESSON_SCHEMA_VERSION; blocks: LessonBlock[] };

export const LIMITS = {
  blocks: 60,
  text: 6000,
  short: 600,
  steps: 20,
  options: 6,
  accepted: 10,
} as const;

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const LAB_IDS: ReadonlySet<string> = new Set(CATALOGUE.map((e) => e.id));

export type ValidateOptions = {
  /** Lab catalogue ids a lab block may reference. Defaults to the built-in catalogue. */
  labIds?: ReadonlySet<string>;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

class Reader {
  constructor(
    private readonly at: string,
    private readonly src: Record<string, unknown>,
    private readonly errors: string[],
  ) {}

  private fail(field: string, message: string) {
    this.errors.push(`${this.at}: ${field} ${message}`);
  }

  /** A string; `required` means it must not be blank. */
  str(field: string, max: number, required: boolean): string {
    const v = this.src[field];
    if (v == null) {
      if (required) this.fail(field, 'is missing');
      return '';
    }
    if (typeof v !== 'string') {
      this.fail(field, 'must be text');
      return '';
    }
    const t = v.trim();
    if (required && !t) this.fail(field, 'is empty');
    if (t.length > max) this.fail(field, `is longer than ${max} characters`);
    return t;
  }

  strList(field: string, maxItems: number, maxLen: number, min = 0): string[] {
    const v = this.src[field];
    if (v == null) {
      if (min > 0) this.fail(field, 'is missing');
      return [];
    }
    if (!Array.isArray(v)) {
      this.fail(field, 'must be a list');
      return [];
    }
    const out: string[] = [];
    for (const item of v) {
      if (typeof item !== 'string') {
        this.fail(field, 'must only hold text');
        return [];
      }
      const t = item.trim();
      if (!t) {
        this.fail(field, 'has an empty entry');
        return [];
      }
      if (t.length > maxLen) this.fail(field, `has an entry longer than ${maxLen} characters`);
      out.push(t);
    }
    if (out.length < min) this.fail(field, `needs at least ${min} entries`);
    if (out.length > maxItems) this.fail(field, `has more than ${maxItems} entries`);
    return out;
  }

  /** A finite number or null. */
  num(field: string): number | null {
    const v = this.src[field];
    if (v == null) return null;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.fail(field, 'must be a number');
      return null;
    }
    return v;
  }

  index(field: string, length: number): number | null {
    const v = this.num(field);
    if (v == null) return null;
    if (!Number.isInteger(v) || v < 0 || v >= length) {
      this.fail(field, 'does not point at one of the options');
      return null;
    }
    return v;
  }
}

function readBlock(raw: unknown, i: number, errors: string[], opts: ValidateOptions): LessonBlock | null {
  const at = `Block ${i + 1}`;
  if (!isObj(raw)) {
    errors.push(`${at}: is not an object`);
    return null;
  }
  const type = raw.type;
  if (typeof type !== 'string' || !(BLOCK_TYPES as readonly string[]).includes(type)) {
    errors.push(`${at}: unknown block type ${JSON.stringify(type)}`);
    return null;
  }
  const r = new Reader(`${at} (${BLOCK_LABELS[type as BlockType].toLowerCase()})`, raw, errors);
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(raw.id) ? raw.id : '';
  if (!id) errors.push(`${at}: id must be 1 to 40 letters, digits, - or _`);
  const before = errors.length;
  let block: LessonBlock;
  switch (type as BlockType) {
    case 'explanation':
      block = { id, type: 'explanation', title: r.str('title', LIMITS.short, false), body: r.str('body', LIMITS.text, true) };
      break;
    case 'worked_example':
      block = {
        id,
        type: 'worked_example',
        problem: r.str('problem', LIMITS.text, true),
        steps: r.strList('steps', LIMITS.steps, LIMITS.text, 1),
        answer: r.str('answer', LIMITS.short, false),
      };
      break;
    case 'prediction': {
      const options = r.strList('options', LIMITS.options, LIMITS.short);
      if (options.length === 1) errors.push(`${at}: a prediction needs no options or at least 2`);
      const correctIndex = options.length ? r.index('correctIndex', options.length) : null;
      block = { id, type: 'prediction', prompt: r.str('prompt', LIMITS.text, true), options, correctIndex, reveal: r.str('reveal', LIMITS.text, true) };
      break;
    }
    case 'check': {
      const format = raw.format;
      if (typeof format !== 'string' || !(CHECK_FORMATS as readonly string[]).includes(format)) {
        errors.push(`${at}: format must be choice, numeric or text`);
        return null;
      }
      const base = { id, type: 'check' as const, question: r.str('question', LIMITS.text, true), explanation: r.str('explanation', LIMITS.text, false), hint: r.str('hint', LIMITS.text, false) };
      const empty = { options: [], correctIndex: null, answer: null, tolerance: null, unit: '', accepted: [] };
      if (format === 'choice') {
        const options = r.strList('options', LIMITS.options, LIMITS.short, 2);
        const correctIndex = r.index('correctIndex', options.length);
        if (correctIndex == null && options.length >= 2 && raw.correctIndex == null) errors.push(`${at}: correctIndex is missing`);
        block = { ...base, ...empty, format, options, correctIndex };
      } else if (format === 'numeric') {
        const answer = r.num('answer');
        if (answer == null && raw.answer == null) errors.push(`${at}: answer is missing`);
        const tolerance = r.num('tolerance');
        if (tolerance != null && tolerance < 0) errors.push(`${at}: tolerance cannot be negative`);
        block = { ...base, ...empty, format, answer, tolerance: tolerance ?? 0, unit: r.str('unit', 40, false) };
      } else {
        block = { ...base, ...empty, format: 'text', accepted: r.strList('accepted', LIMITS.accepted, LIMITS.short, 1) };
      }
      break;
    }
    case 'lab': {
      const entryId = r.str('entryId', 80, true);
      if (entryId && !(opts.labIds ?? LAB_IDS).has(entryId)) errors.push(`${at}: "${entryId}" is not a Lab experiment`);
      const savedId = typeof raw.savedId === 'string' && raw.savedId.trim() ? raw.savedId.trim() : null;
      block = { id, type: 'lab', entryId, savedId, prompt: r.str('prompt', LIMITS.text, false) };
      break;
    }
    case 'recall':
      block = { id, type: 'recall', prompt: r.str('prompt', LIMITS.text, true), answer: r.str('answer', LIMITS.text, true) };
      break;
    case 'reflection':
      block = { id, type: 'reflection', prompt: r.str('prompt', LIMITS.text, true) };
      break;
  }
  return errors.length === before ? block : null;
}

/** Validates lesson content of any origin. Never throws. */
export function validateLesson(raw: unknown, opts: ValidateOptions = {}): Validation<LessonContent> {
  if (!isObj(raw)) return { ok: false, errors: ['The lesson is not an object'] };
  const version = raw.version;
  if (version !== LESSON_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        typeof version === 'number' && version > LESSON_SCHEMA_VERSION
          ? `This lesson uses schema version ${version}, which is newer than this build understands (${LESSON_SCHEMA_VERSION})`
          : `Unknown lesson schema version ${JSON.stringify(version)}`,
      ],
    };
  }
  if (!Array.isArray(raw.blocks)) return { ok: false, errors: ['blocks must be a list'] };
  if (raw.blocks.length === 0) return { ok: false, errors: ['A lesson needs at least one block'] };
  if (raw.blocks.length > LIMITS.blocks) return { ok: false, errors: [`A lesson can hold at most ${LIMITS.blocks} blocks`] };
  const errors: string[] = [];
  const blocks: LessonBlock[] = [];
  const ids = new Set<string>();
  raw.blocks.forEach((b, i) => {
    const block = readBlock(b, i, errors, opts);
    if (!block) return;
    if (ids.has(block.id)) {
      errors.push(`Block ${i + 1}: id "${block.id}" is used twice`);
      return;
    }
    ids.add(block.id);
    blocks.push(block);
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: { version: LESSON_SCHEMA_VERSION, blocks } };
}

/** Parses stored JSON and validates it. */
export function parseLessonContent(json: string, opts: ValidateOptions = {}): Validation<LessonContent> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: ['The stored lesson is not valid JSON'] };
  }
  return validateLesson(raw, opts);
}

// ---- Building blocks --------------------------------------------------------

let counter = 0;
/** Short block id, unique within a lesson. */
export function newBlockId(taken: Iterable<string> = []): string {
  const used = new Set(taken);
  for (;;) {
    counter = (counter + 1) % 1_000_000;
    const id = `b${Date.now().toString(36).slice(-5)}${counter.toString(36)}`;
    if (!used.has(id)) return id;
  }
}

/** A fresh block of a type, with placeholders the editor asks the student to fill in. */
export function emptyBlock(type: BlockType, id: string): LessonBlock {
  switch (type) {
    case 'explanation':
      return { id, type, title: '', body: '' };
    case 'worked_example':
      return { id, type, problem: '', steps: [''], answer: '' };
    case 'prediction':
      return { id, type, prompt: '', options: [], correctIndex: null, reveal: '' };
    case 'check':
      return { id, type, question: '', format: 'choice', options: ['', ''], correctIndex: 0, answer: null, tolerance: 0, unit: '', accepted: [], explanation: '', hint: '' };
    case 'lab':
      return { id, type, entryId: CATALOGUE[0]?.id ?? '', savedId: null, prompt: '' };
    case 'recall':
      return { id, type, prompt: '', answer: '' };
    case 'reflection':
      return { id, type, prompt: 'What was new to you here, and what would you still get wrong?' };
  }
}

/** One-line description of a block, for lists and the editor outline. */
export function blockSummary(block: LessonBlock): string {
  const first = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 90);
  switch (block.type) {
    case 'explanation':
      return first(block.title || block.body);
    case 'worked_example':
      return first(block.problem);
    case 'prediction':
      return first(block.prompt);
    case 'check':
      return first(block.question);
    case 'lab':
      return CATALOGUE.find((e) => e.id === block.entryId)?.title ?? block.entryId;
    case 'recall':
      return first(block.prompt);
    case 'reflection':
      return first(block.prompt);
  }
}

// ---- Editing helpers (pure, used by the editor and tested) --------------------

export function moveBlock(blocks: readonly LessonBlock[], from: number, to: number): LessonBlock[] {
  if (from < 0 || from >= blocks.length || to < 0 || to >= blocks.length || from === to) return [...blocks];
  const next = [...blocks];
  const [b] = next.splice(from, 1);
  next.splice(to, 0, b!);
  return next;
}

export function insertBlock(blocks: readonly LessonBlock[], index: number, block: LessonBlock): LessonBlock[] {
  const next = [...blocks];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, block);
  return next;
}

export function removeBlock(blocks: readonly LessonBlock[], id: string): LessonBlock[] {
  return blocks.filter((b) => b.id !== id);
}
