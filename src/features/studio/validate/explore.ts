import { catalogueEntry } from '@/features/lab/catalogue';
import { parseVisualization, type Visualization } from '@/features/lab/schema';

import {
  arr,
  bool,
  citations,
  CITATIONS_SCHEMA,
  cleanText,
  finite,
  isObject,
  list,
  nullableNum,
  nullableStr,
  obj,
  oneOf,
  Problems,
  requiredText,
  str,
  strEnum,
  textList,
  type CitableIndex,
  type Citation,
  type Validated,
} from './common';

/**
 * Connected-intelligence outputs: Concept Translator, Build It projects,
 * Reverse Engineering, What If and Concept DNA. Visualisations are accepted
 * only through the Lab's validated schema, and Lab links only to experiments
 * that exist in the Lab catalogue.
 */

export type ExploreCtx = { index: CitableIndex; conceptIds: ReadonlySet<string> };

/** A Lab experiment id from the catalogue, or null for anything else. */
export function labLink(v: unknown): string | null {
  const id = cleanText(v, 40);
  return id && catalogueEntry(id) ? id : null;
}

// ---- Concept Translator ------------------------------------------------------------------

export const REPRESENTATIONS = ['verbal', 'symbolic', 'graphical', 'numerical', 'analogy'] as const;
export type RepresentationKind = (typeof REPRESENTATIONS)[number];

export const REPRESENTATION_LABELS: Record<RepresentationKind, string> = {
  verbal: 'In words',
  symbolic: 'Symbols',
  graphical: 'Graph',
  numerical: 'Numbers',
  analogy: 'Physical analogy',
};

/** Whether a representation is exact or an approximation (the directive asks to tell them apart). */
export const EXACTNESS = ['exact', 'approximate', 'simulated', 'qualitative'] as const;
export type Exactness = (typeof EXACTNESS)[number];

export type Representation = {
  kind: RepresentationKind;
  title: string;
  body: string;
  exactness: Exactness;
  /** Where this representation stops being faithful (required for analogies). */
  limits: string;
  /** A Lab visualisation, only after it passed the Lab validator. */
  visualization: Visualization | null;
  citations: Citation[];
};

export type TranslatorContent = {
  concept: string;
  conceptId: string | null;
  representations: Representation[];
  /** Representations the model judged not meaningful for this concept, with why. */
  omitted: { kind: RepresentationKind; reason: string }[];
  consistency: string;
  /** Exercises that ask the learner to move between two representations. */
  translations: { from: RepresentationKind; to: RepresentationKind; prompt: string; answer: string }[];
};

export const TRANSLATOR_SCHEMA = obj({
  concept: str,
  conceptId: nullableStr,
  representations: arr(
    obj({
      kind: strEnum(REPRESENTATIONS),
      meaningful: bool,
      title: str,
      body: str,
      exactness: strEnum(EXACTNESS),
      limits: str,
      visualizationJson: nullableStr,
      citations: CITATIONS_SCHEMA,
    }),
  ),
  consistency: str,
  translations: arr(obj({ from: strEnum(REPRESENTATIONS), to: strEnum(REPRESENTATIONS), prompt: str, answer: str })),
});

export function validateTranslator(input: unknown, ctx: ExploreCtx): Validated<TranslatorContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The translation is not an object'] };
  const representations: Representation[] = [];
  const omitted: TranslatorContent['omitted'] = [];
  const seen = new Set<RepresentationKind>();
  for (const raw of list(input.representations, 10)) {
    if (!isObject(raw)) continue;
    const kind = oneOf(REPRESENTATIONS, raw.kind, 'verbal');
    if (raw.kind !== kind || seen.has(kind)) continue;
    seen.add(kind);
    const body = cleanText(raw.body, 4000);
    if (raw.meaningful === false || !body) {
      omitted.push({ kind, reason: cleanText(raw.limits, 300) || cleanText(raw.body, 300) || 'Not meaningful for this concept.' });
      continue;
    }
    let visualization: Visualization | null = null;
    if (kind === 'graphical' && typeof raw.visualizationJson === 'string' && raw.visualizationJson.trim()) {
      const parsed = parseVisualization(raw.visualizationJson.slice(0, 20_000));
      if (parsed.ok) visualization = parsed.value;
      else p.warn('The proposed interactive graph did not pass the Lab checks, so only its description is shown.');
    }
    const limits = cleanText(raw.limits, 1000);
    if (kind === 'analogy' && !limits) p.warn('The analogy did not say where it breaks down.');
    representations.push({
      kind,
      title: cleanText(raw.title, 120) || REPRESENTATION_LABELS[kind],
      body,
      exactness: oneOf(EXACTNESS, raw.exactness, 'qualitative'),
      limits,
      visualization,
      citations: citations(p, raw.citations, ctx.index),
    });
  }
  representations.sort((a, b) => REPRESENTATIONS.indexOf(a.kind) - REPRESENTATIONS.indexOf(b.kind));
  if (representations.length < 2) p.error('A translation needs at least two meaningful representations');
  const present = new Set(representations.map((r) => r.kind));
  const translations = list(input.translations, 6)
    .filter(isObject)
    .map((t) => ({
      from: oneOf(REPRESENTATIONS, t.from, 'verbal'),
      to: oneOf(REPRESENTATIONS, t.to, 'symbolic'),
      prompt: cleanText(t.prompt, 600),
      answer: cleanText(t.answer, 2000),
    }))
    .filter((t) => t.prompt && t.answer && t.from !== t.to && present.has(t.from) && present.has(t.to));
  const conceptId = cleanText(input.conceptId, 40);
  return p.result({
    concept: requiredText(p, input.concept, 120, 'The concept'),
    conceptId: conceptId && ctx.conceptIds.has(conceptId) ? conceptId : null,
    representations,
    omitted,
    consistency: cleanText(input.consistency, 1500),
    translations,
  });
}

// ---- Build It ----------------------------------------------------------------------------

export const TEST_KINDS = ['numeric', 'exact', 'check'] as const;
export type TestKind = (typeof TEST_KINDS)[number];

/**
 * A verification test. The learner runs their own code and enters what it
 * printed; the app compares deterministically. `check` tests are
 * statements the learner confirms (for behaviour that has no single value).
 */
export type ProjectTest = {
  kind: TestKind;
  description: string;
  /** The input or setup to run with. */
  input: string;
  /** Expected value: a number for numeric tests, text for exact tests, empty for checks. */
  expected: string;
  /** Allowed absolute difference for numeric tests. */
  tolerance: number;
};

export type Milestone = { title: string; goal: string; instructions: string; hints: string[]; tests: ProjectTest[] };

export type ProjectContent = {
  title: string;
  summary: string;
  language: string;
  objectives: string[];
  prerequisites: string[];
  constraints: string[];
  milestones: Milestone[];
  reflection: string[];
  extensions: string[];
  labExperimentId: string | null;
  conceptId: string | null;
};

export const PROJECT_LIMITS = { milestones: 8, hints: 4, tests: 6, starterLines: 12 } as const;

export const PROJECT_SCHEMA = obj({
  title: str,
  summary: str,
  language: str,
  objectives: arr(str),
  prerequisites: arr(str),
  constraints: arr(str),
  milestones: arr(
    obj({
      title: str,
      goal: str,
      instructions: str,
      hints: arr(str),
      tests: arr(obj({ kind: strEnum(TEST_KINDS), description: str, input: str, expected: str, tolerance: nullableNum })),
    }),
  ),
  reflection: arr(str),
  extensions: arr(str),
  labExperimentId: nullableStr,
  conceptId: nullableStr,
});

/**
 * Removes fenced code blocks longer than `maxLines` (the project must not
 * hand over a complete solution); short starter snippets stay.
 */
export function withoutLongCode(text: string, maxLines: number = PROJECT_LIMITS.starterLines): { text: string; removed: number } {
  let removed = 0;
  const out = text.replace(/```[^\n]*\n([\s\S]*?)```/g, (block, body: string) => {
    if (body.split('\n').filter((l) => l.trim()).length <= maxLines) return block;
    removed++;
    return '_A longer code listing was removed: write this part yourself._';
  });
  return { text: out, removed };
}

function validateTest(raw: Record<string, unknown>): ProjectTest | null {
  const kind = oneOf(TEST_KINDS, raw.kind, 'check');
  const description = cleanText(raw.description, 400);
  if (!description) return null;
  const input = cleanText(raw.input, 400);
  const expected = cleanText(raw.expected, 200);
  if (kind === 'numeric') {
    const value = Number(expected);
    if (!expected || !Number.isFinite(value)) return { kind: 'check', description, input, expected: '', tolerance: 0 };
    const tol = finite(raw.tolerance);
    return { kind, description, input, expected: String(value), tolerance: tol != null && tol >= 0 ? Math.min(tol, 1e6) : Math.max(1e-9, Math.abs(value) * 1e-6) };
  }
  if (kind === 'exact' && !expected) return { kind: 'check', description, input, expected: '', tolerance: 0 };
  return { kind, description, input, expected: kind === 'check' ? '' : expected, tolerance: 0 };
}

export function validateProject(input: unknown, ctx: ExploreCtx): Validated<ProjectContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The project is not an object'] };
  let removed = 0;
  const milestones = list(input.milestones, PROJECT_LIMITS.milestones)
    .filter(isObject)
    .map((m) => {
      const instructions = withoutLongCode(cleanText(m.instructions, 5000));
      removed += instructions.removed;
      const hints = textList(m.hints, PROJECT_LIMITS.hints, 1200).map((h) => {
        const r = withoutLongCode(h);
        removed += r.removed;
        return r.text;
      });
      return {
        title: cleanText(m.title, 100),
        goal: cleanText(m.goal, 500),
        instructions: instructions.text,
        hints,
        tests: list(m.tests, PROJECT_LIMITS.tests)
          .filter(isObject)
          .map(validateTest)
          .filter((t): t is ProjectTest => !!t),
      };
    })
    .filter((m) => m.title && m.instructions);
  if (removed) p.warn('Long code listings were removed so the project does not give away the solution.');
  if (milestones.length < 2) p.error('A project needs at least two milestones');
  const untested = milestones.filter((m) => !m.tests.length).length;
  if (untested) p.warn(`${untested} milestone${untested === 1 ? ' has' : 's have'} no checks; you mark ${untested === 1 ? 'it' : 'them'} done yourself.`);
  const conceptId = cleanText(input.conceptId, 40);
  return p.result({
    title: requiredText(p, input.title, 120, 'A title'),
    summary: cleanText(input.summary, 1500),
    language: cleanText(input.language, 40),
    objectives: textList(input.objectives, 8, 300),
    prerequisites: textList(input.prerequisites, 8, 200),
    constraints: textList(input.constraints, 8, 300),
    milestones,
    reflection: textList(input.reflection, 5, 300),
    extensions: textList(input.extensions, 5, 300),
    labExperimentId: labLink(input.labExperimentId),
    conceptId: conceptId && ctx.conceptIds.has(conceptId) ? conceptId : null,
  });
}

// ---- Reverse Engineering -----------------------------------------------------------------

export type ReverseContent = {
  title: string;
  system: string;
  labExperimentId: string | null;
  stages: { observation: string; question: string; reveal: string; principle: string }[];
  principles: { name: string; statement: string; conceptId: string | null }[];
  formalization: string;
  transfer: string;
  citations: Citation[];
};

export const REVERSE_SCHEMA = obj({
  title: str,
  system: str,
  labExperimentId: nullableStr,
  stages: arr(obj({ observation: str, question: str, reveal: str, principle: str })),
  principles: arr(obj({ name: str, statement: str, conceptId: nullableStr })),
  formalization: str,
  transfer: str,
  citations: CITATIONS_SCHEMA,
});

export function validateReverse(input: unknown, ctx: ExploreCtx): Validated<ReverseContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The investigation is not an object'] };
  const stages = list(input.stages, 8)
    .filter(isObject)
    .map((s) => ({ observation: cleanText(s.observation, 1500), question: cleanText(s.question, 500), reveal: cleanText(s.reveal, 2500), principle: cleanText(s.principle, 200) }))
    .filter((s) => s.observation && s.question && s.reveal);
  if (stages.length < 2) p.error('An investigation needs at least two stages');
  const principles = list(input.principles, 8)
    .filter(isObject)
    .map((x) => {
      const id = cleanText(x.conceptId, 40);
      return { name: cleanText(x.name, 120), statement: cleanText(x.statement, 1200), conceptId: id && ctx.conceptIds.has(id) ? id : null };
    })
    .filter((x) => x.name && x.statement);
  return p.result({
    title: requiredText(p, input.title, 120, 'A title'),
    system: requiredText(p, input.system, 3000, 'The system'),
    labExperimentId: labLink(input.labExperimentId),
    stages,
    principles,
    formalization: cleanText(input.formalization, 4000),
    transfer: cleanText(input.transfer, 800),
    citations: citations(p, input.citations, ctx.index),
  });
}

// ---- What If -----------------------------------------------------------------------------

export const CHANGE_KINDS = ['parameter', 'assumption', 'boundary', 'initial'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export const CHANGE_LABELS: Record<ChangeKind, string> = {
  parameter: 'Parameter',
  assumption: 'Assumption',
  boundary: 'Boundary condition',
  initial: 'Initial condition',
};

export type WhatIfContent = {
  title: string;
  baseline: string;
  assumptions: string[];
  labExperimentId: string | null;
  scenarios: { kind: ChangeKind; change: string; question: string; outcome: string; explanation: string }[];
  citations: Citation[];
};

export const WHAT_IF_SCHEMA = obj({
  title: str,
  baseline: str,
  assumptions: arr(str),
  labExperimentId: nullableStr,
  scenarios: arr(obj({ kind: strEnum(CHANGE_KINDS), change: str, question: str, outcome: str, explanation: str })),
  citations: CITATIONS_SCHEMA,
});

export function validateWhatIf(input: unknown, ctx: ExploreCtx): Validated<WhatIfContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The scenario set is not an object'] };
  const scenarios = list(input.scenarios, 10)
    .filter(isObject)
    .map((s) => ({
      kind: oneOf(CHANGE_KINDS, s.kind, 'parameter'),
      change: cleanText(s.change, 400),
      question: cleanText(s.question, 500),
      outcome: cleanText(s.outcome, 1500),
      explanation: cleanText(s.explanation, 2500),
    }))
    .filter((s) => s.change && s.question && s.outcome);
  if (scenarios.length < 2) p.error('What if needs at least two scenarios');
  return p.result({
    title: requiredText(p, input.title, 120, 'A title'),
    baseline: requiredText(p, input.baseline, 3000, 'The baseline'),
    assumptions: textList(input.assumptions, 10, 300),
    labExperimentId: labLink(input.labExperimentId),
    scenarios,
    citations: citations(p, input.citations, ctx.index),
  });
}

// ---- Concept DNA -------------------------------------------------------------------------

export type DnaComponent = {
  name: string;
  role: string;
  /** Names of other components this one builds on. */
  dependsOn: string[];
  conceptId: string | null;
  /** A short question that checks this component without re-teaching it. */
  check: string;
  checkAnswer: string;
};

export type DnaContent = { concept: string; conceptId: string | null; summary: string; components: DnaComponent[] };

export const DNA_SCHEMA = obj({
  concept: str,
  conceptId: nullableStr,
  summary: str,
  components: arr(obj({ name: str, role: str, dependsOn: arr(str), conceptId: nullableStr, check: str, checkAnswer: str })),
});

const key = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Validates a breakdown into components. Dependencies must name other
 * components; any dependency that would close a loop is dropped, so the
 * components always form a DAG and can be put in learning order.
 */
export function validateDna(input: unknown, ctx: ExploreCtx): Validated<DnaContent> {
  const p = new Problems();
  if (!isObject(input)) return { ok: false, errors: ['The breakdown is not an object'] };
  const seen = new Set<string>();
  const components: DnaComponent[] = [];
  for (const raw of list(input.components, 16)) {
    if (!isObject(raw)) continue;
    const name = cleanText(raw.name, 120);
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    const id = cleanText(raw.conceptId, 40);
    components.push({
      name,
      role: cleanText(raw.role, 600),
      dependsOn: textList(raw.dependsOn, 8, 120),
      conceptId: id && ctx.conceptIds.has(id) ? id : null,
      check: cleanText(raw.check, 500),
      checkAnswer: cleanText(raw.checkAnswer, 1200),
    });
  }
  if (components.length < 2) p.error('A breakdown needs at least two components');
  // Keep only dependencies on known components, adding edges one by one and refusing loops.
  const byKey = new Map(components.map((c) => [key(c.name), c]));
  const graph = new Map<string, Set<string>>(components.map((c) => [key(c.name), new Set<string>()]));
  const reaches = (from: string, to: string): boolean => {
    const stack = [from];
    const visited = new Set<string>();
    while (stack.length) {
      const n = stack.pop()!;
      if (n === to) return true;
      if (visited.has(n)) continue;
      visited.add(n);
      for (const m of graph.get(n) ?? []) stack.push(m);
    }
    return false;
  };
  let loops = 0;
  for (const c of components) {
    const kept: string[] = [];
    for (const d of c.dependsOn) {
      const target = byKey.get(key(d));
      if (!target || target === c) continue;
      // c depends on target: an edge c → target. A loop exists if target already reaches c.
      if (reaches(key(target.name), key(c.name))) {
        loops++;
        continue;
      }
      graph.get(key(c.name))!.add(key(target.name));
      if (!kept.includes(target.name)) kept.push(target.name);
    }
    c.dependsOn = kept;
  }
  if (loops) p.warn('Some dependencies went in a circle and were removed.');
  const conceptId = cleanText(input.conceptId, 40);
  return p.result({
    concept: requiredText(p, input.concept, 120, 'The concept'),
    conceptId: conceptId && ctx.conceptIds.has(conceptId) ? conceptId : null,
    summary: cleanText(input.summary, 1500),
    components,
  });
}
