import { db } from '@/database/client';
import { studioRepo, type StudioRecord } from '@/database/repositories/studio';

import { freshness, inputsHash, type Freshness } from './cache';
import { readContent, type StudioContent } from './content';
import { STUDIO_PROMPT_VERSION } from './prompts';

export type LoadedArtifact = { record: StudioRecord; content: StudioContent | null; freshness: Freshness };

/**
 * Loads an output, validates its stored content again, and works out
 * whether it still matches its inputs (deleted sources, edited notebook
 * pages, an older prompt version).
 */
export async function loadArtifact(id: string): Promise<LoadedArtifact | null> {
  const record = await studioRepo.get(db(), id);
  if (!record) return null;
  const content = readContent(record.kind, record.contentJson, { sources: record.sources, settings: record.settings });
  const { present, missing } = await studioRepo.presentSources(db(), record.sources);
  const pageIds = present.flatMap((s) => (s.kind === 'notebook' ? s.pageIds : []));
  const versions = await studioRepo.pageVersions(db(), pageIds);
  const current = inputsHash({ kind: record.kind, topic: record.topic, settings: record.settings, sources: record.sources, conceptId: record.conceptId }, versions);
  return {
    record,
    content,
    freshness: freshness({ inputsHash: record.inputsHash, promptVersion: record.promptVersion }, { inputsHash: current, promptVersion: STUDIO_PROMPT_VERSION, missingSources: missing }),
  };
}
