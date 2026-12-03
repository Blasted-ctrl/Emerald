import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { requestJson, type ContentPart } from '@/services/ai/client';
import { buildMaterial, CITATION_RULES, type MaterialItem } from '@/services/ai/material';

import type { CardDraft } from './drafts';
import { buildInstructions, buildRequest, CARDS_SCHEMA, toDrafts, type CardStyle, type RawCard } from './generatePrompt';

/**
 * Generates flashcard drafts from the selected material through the user's
 * AI server. Records token usage. The drafts are not saved: the student
 * reviews them first.
 */
export async function generateCards(opts: {
  items: MaterialItem[];
  count: number;
  style: CardStyle;
  focus: string;
  signal?: AbortSignal;
  onProgress?: (label: string) => void;
}): Promise<CardDraft[]> {
  const hasMaterial = opts.items.length > 0;
  if (!hasMaterial && !opts.focus.trim()) throw new Error('Select material or describe the topic to write cards about.');

  let parts: ContentPart[] = [];
  if (hasMaterial) {
    opts.onProgress?.('Preparing material');
    parts = (await buildMaterial(opts.items, opts.onProgress)).parts;
  }
  opts.onProgress?.('Writing cards');
  const { data, model, usage } = await requestJson<{ cards: RawCard[] }>({
    task: 'generation',
    instructions: buildInstructions({ count: opts.count, style: opts.style, focus: opts.focus, hasMaterial, citationRules: CITATION_RULES }),
    messages: [{ role: 'user', content: [...parts, { type: 'text', text: buildRequest({ count: opts.count, focus: opts.focus, hasMaterial }) }] }],
    schema: { name: CARDS_SCHEMA.name, schema: CARDS_SCHEMA.schema as unknown as Record<string, unknown> },
    signal: opts.signal,
  });
  await aiUsageRepo.record(db(), 'cards', model, usage).catch((e: unknown) => console.warn('[flashcards] usage not recorded', e));
  return toDrafts(data, opts.count);
}
