import { AUDIO_SCHEMA, validateAudio, type AudioContent } from './audio/script';
import type { StudioSource } from './cache';
import type { StudioKind } from './kinds';
import type { StudioSettings } from './settings';
import { citableIndex, type Validated } from './validate/common';
import {
  DNA_SCHEMA,
  PROJECT_SCHEMA,
  REVERSE_SCHEMA,
  TRANSLATOR_SCHEMA,
  validateDna,
  validateProject,
  validateReverse,
  validateTranslator,
  validateWhatIf,
  WHAT_IF_SCHEMA,
  type DnaContent,
  type ProjectContent,
  type ReverseContent,
  type TranslatorContent,
  type WhatIfContent,
} from './validate/explore';
import {
  COMPARISON_SCHEMA,
  FAQ_SCHEMA,
  FORMULA_SHEET_SCHEMA,
  GLOSSARY_SCHEMA,
  GUIDE_SCHEMA,
  MIND_MAP_SCHEMA,
  validateComparison,
  validateFaq,
  validateFormulaSheet,
  validateGlossary,
  validateGuide,
  validateMindMap,
  type ComparisonContent,
  type FaqContent,
  type FormulaSheetContent,
  type GlossaryContent,
  type GuideContent,
  type MindMapContent,
  type MindNode,
} from './validate/read';

/** The validated content of each kind. */
export type ContentOf = {
  guide: GuideContent;
  formula_sheet: FormulaSheetContent;
  glossary: GlossaryContent;
  faq: FaqContent;
  mind_map: MindMapContent;
  comparison: ComparisonContent;
  audio: AudioContent;
  translator: TranslatorContent;
  project: ProjectContent;
  reverse: ReverseContent;
  what_if: WhatIfContent;
  dna: DnaContent;
};

export type StudioContent = { [K in StudioKind]: { kind: K; data: ContentOf[K] } }[StudioKind];

/** Bumped when a content shape changes; stored with each output. */
export const CONTENT_SCHEMA_VERSION = 1;

export const SCHEMAS: Record<StudioKind, Record<string, unknown>> = {
  guide: GUIDE_SCHEMA,
  formula_sheet: FORMULA_SHEET_SCHEMA,
  glossary: GLOSSARY_SCHEMA,
  faq: FAQ_SCHEMA,
  mind_map: MIND_MAP_SCHEMA,
  comparison: COMPARISON_SCHEMA,
  audio: AUDIO_SCHEMA,
  translator: TRANSLATOR_SCHEMA,
  project: PROJECT_SCHEMA,
  reverse: REVERSE_SCHEMA,
  what_if: WHAT_IF_SCHEMA,
  dna: DNA_SCHEMA,
};

export type ValidationContext = {
  sources: readonly StudioSource[];
  settings: StudioSettings;
  /** Concept ids the model was allowed to link to. */
  conceptIds: ReadonlySet<string>;
};

/** Validates untrusted model output for a kind. */
export function validateContent(kind: StudioKind, raw: unknown, ctx: ValidationContext): Validated<StudioContent> {
  const index = citableIndex(ctx.sources);
  const explore = { index, conceptIds: ctx.conceptIds };
  const wrap = <K extends StudioKind>(k: K, r: Validated<ContentOf[K]>): Validated<StudioContent> =>
    r.ok ? { ok: true, value: { kind: k, data: r.value } as StudioContent, warnings: r.warnings } : r;
  switch (kind) {
    case 'guide':
      return wrap(kind, validateGuide(raw, { index }));
    case 'formula_sheet':
      return wrap(kind, validateFormulaSheet(raw, { index }));
    case 'glossary':
      return wrap(kind, validateGlossary(raw, { index }));
    case 'faq':
      return wrap(kind, validateFaq(raw, { index }));
    case 'mind_map':
      return wrap(kind, validateMindMap(raw));
    case 'comparison':
      return wrap(kind, validateComparison(raw, { index }));
    case 'audio':
      return wrap(kind, validateAudio(raw, { index, style: ctx.settings.audioStyle }));
    case 'translator':
      return wrap(kind, validateTranslator(raw, explore));
    case 'project':
      return wrap(kind, validateProject(raw, explore));
    case 'reverse':
      return wrap(kind, validateReverse(raw, explore));
    case 'what_if':
      return wrap(kind, validateWhatIf(raw, explore));
    case 'dna':
      return wrap(kind, validateDna(raw, explore));
  }
}

function flattenMindMap(root: MindNode): { id: string; label: string; parentId: string | null; note: string }[] {
  const out: { id: string; label: string; parentId: string | null; note: string }[] = [];
  const walk = (n: MindNode, parent: string | null) => {
    out.push({ id: n.id, label: n.label, parentId: parent, note: n.note });
    n.children.forEach((c) => walk(c, n.id));
  };
  walk(root, null);
  return out;
}

/**
 * The stored content in the shape the model produces, so stored content can
 * be validated again on read with the same validator.
 */
export function toRaw(content: StudioContent): unknown {
  switch (content.kind) {
    case 'mind_map':
      return { title: content.data.title, nodes: flattenMindMap(content.data.root) };
    case 'translator': {
      const d = content.data;
      return {
        ...d,
        representations: [
          ...d.representations.map((r) => ({
            kind: r.kind,
            meaningful: true,
            title: r.title,
            body: r.body,
            exactness: r.exactness,
            limits: r.limits,
            visualizationJson: r.visualization ? JSON.stringify(r.visualization) : null,
            citations: r.citations,
          })),
          ...d.omitted.map((o) => ({ kind: o.kind, meaningful: false, title: '', body: '', exactness: 'qualitative', limits: o.reason, visualizationJson: null, citations: [] })),
        ],
      };
    }
    default:
      return content.data;
  }
}

/** Accepts any concept id: used when re-reading stored content (the link was checked when it was made). */
export const ANY_CONCEPT: ReadonlySet<string> = { has: () => true } as unknown as ReadonlySet<string>;

/** Parses and re-validates stored content; null when it no longer passes. */
export function readContent(kind: StudioKind, json: string, ctx: Omit<ValidationContext, 'conceptIds'>): StudioContent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const r = validateContent(kind, raw, { ...ctx, conceptIds: ANY_CONCEPT });
  return r.ok ? r.value : null;
}

/** A display title for any content. */
export function contentTitle(content: StudioContent): string {
  switch (content.kind) {
    case 'translator':
    case 'dna':
      return content.data.concept;
    default:
      return content.data.title;
  }
}
