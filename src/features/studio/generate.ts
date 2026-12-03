import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { studioRepo, type StudioSummary } from '@/database/repositories/studio';
import { requestJson, type ContentPart } from '@/services/ai/client';
import { buildMaterial } from '@/services/ai/material';
import { mutate } from '@/stores/dataStore';
import type { ID } from '@/types/models';

import { inputsHash, storableSources, type StudioSource } from './cache';
import { CONTENT_SCHEMA_VERSION, contentTitle, SCHEMAS, toRaw, validateContent } from './content';
import type { StudioKind } from './kinds';
import { CONCEPT_LINK_KINDS, requestNoun, STUDIO_PROMPT_VERSION, studioInstructions, studioRequest } from './prompts';
import { MAX_TOPIC, normalizeSettings, normalizeText, type StudioSettings } from './settings';

/**
 * Generates Studio outputs through the user's AI server: material is built
 * from the selected pages, the model answers in strict JSON, the answer is
 * validated, and only validated content is stored together with its cache
 * key (inputs hash and prompt version).
 */

export type StudioRequest = {
  kind: StudioKind;
  topic: string;
  settings: StudioSettings;
  sources: readonly StudioSource[];
  conceptId: ID | null;
  courseId: ID | null;
  courseName: string | null;
};

/** How many of the learner's concepts are offered for linking. */
const MAX_LINKABLE_CONCEPTS = 150;

/** The cache key for a request, reading the current version of every notebook page in it. */
export async function requestHash(req: StudioRequest): Promise<string> {
  const sources = storableSources(req.sources);
  const pageIds = sources.flatMap((s) => (s.kind === 'notebook' ? s.pageIds : []));
  const versions = await studioRepo.pageVersions(db(), pageIds);
  return inputsHash({ kind: req.kind, topic: req.topic, settings: req.settings, sources, conceptId: req.conceptId }, versions);
}

/** A stored output with exactly these inputs, if any (it may be from an older prompt version). */
export async function findCached(req: StudioRequest): Promise<StudioSummary | null> {
  return studioRepo.findCached(db(), req.kind, await requestHash(req));
}

export class StudioValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(`The AI's answer did not pass Emerald's checks, so nothing was saved (${problems.slice(0, 3).join('; ')}). Try again, or change the settings.`);
    this.name = 'StudioValidationError';
  }
}

async function linkableConcepts(kind: StudioKind, conceptId: ID | null): Promise<{ id: string; name: string }[]> {
  if (!CONCEPT_LINK_KINDS.includes(kind)) return [];
  const all = await knowledgeRepo.listConcepts(db());
  const first = all.filter((c) => c.id === conceptId);
  const rest = all.filter((c) => c.id !== conceptId);
  return [...first, ...rest].slice(0, MAX_LINKABLE_CONCEPTS).map((c) => ({ id: c.id, name: c.name }));
}

/**
 * Generates an output. With `replaceId` the existing output is regenerated
 * in place (its previous version is kept for undo); otherwise a new one is
 * created. Returns the id.
 */
export async function generate(
  req: StudioRequest,
  opts: { replaceId?: ID; signal?: AbortSignal; onProgress?: (label: string) => void } = {},
): Promise<ID> {
  const settings = normalizeSettings(req.settings);
  const topic = normalizeText(req.topic, MAX_TOPIC);
  const sources = storableSources(req.sources);
  if (!sources.length && !topic) throw new Error('Choose material or describe the topic first.');

  const concept = req.conceptId ? await knowledgeRepo.getConcept(db(), req.conceptId) : null;
  const concepts = await linkableConcepts(req.kind, concept?.id ?? null);
  const hash = await requestHash({ ...req, topic, settings, sources });

  let parts: ContentPart[] = [];
  if (sources.length) {
    opts.onProgress?.('Preparing material');
    parts = (await buildMaterial(sources, opts.onProgress)).parts;
  }
  const conceptLine = concept ? `\nThe concept in the learner's knowledge graph: ${concept.name} (id ${concept.id})${concept.description ? ` — ${concept.description.slice(0, 400)}` : ''}.` : '';
  opts.onProgress?.(`Writing ${requestNoun(req.kind)}`);
  const result = await requestJson<unknown>({
    task: 'generation',
    reasoning: req.kind === 'project' || req.kind === 'translator' || req.kind === 'what_if' ? 'medium' : undefined,
    instructions: studioInstructions({ kind: req.kind, settings, hasMaterial: parts.length > 0, courseName: req.courseName, concepts }),
    messages: [{ role: 'user', content: [...parts, { type: 'text', text: studioRequest(req.kind, topic || concept?.name || '', parts.length > 0) + conceptLine }] }],
    schema: { name: `studio_${req.kind}`, schema: SCHEMAS[req.kind] },
    signal: opts.signal,
  });
  await aiUsageRepo.record(db(), 'studio', result.model, result.usage).catch((e: unknown) => console.warn('[studio] usage not recorded', e));

  opts.onProgress?.('Checking the result');
  const checked = validateContent(req.kind, result.data, { sources, settings, conceptIds: new Set(concepts.map((c) => c.id)) });
  if (!checked.ok) throw new StudioValidationError(checked.errors);
  const content = checked.value;
  const record = {
    title: contentTitle(content),
    contentJson: JSON.stringify(toRaw(content)),
    warnings: checked.warnings,
    model: result.model,
    inputsHash: hash,
    promptVersion: STUDIO_PROMPT_VERSION,
    schemaVersion: CONTENT_SCHEMA_VERSION,
    sources,
  };
  if (opts.replaceId) {
    const id = opts.replaceId;
    await mutate(['studio'], () => studioRepo.replaceContent(db(), id, record));
    return id;
  }
  return mutate(['studio'], () =>
    studioRepo.create(db(), { ...record, kind: req.kind, courseId: req.courseId, conceptId: concept?.id ?? null, topic, settings }),
  );
}
