import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { requestJson } from '@/services/ai/client';

import {
  buildInstructions,
  buildRequest,
  LESSON_JSON_SCHEMA,
  lessonFromAi,
  MAX_GENERATED_BLOCKS,
  MIN_GENERATED_BLOCKS,
  type GeneratedLesson,
  type LessonLevel,
} from './generatePrompt';

/**
 * Asks the user's AI server for a lesson and validates it strictly. Nothing
 * is saved here: the caller stores it and opens it in the editor for review.
 * Lessons never need the server; this is only a shortcut to a first draft.
 */
export async function generateLesson(opts: {
  topic: string;
  focus: string;
  level: LessonLevel;
  blocks: number;
  conceptName: string | null;
  courseName: string | null;
  signal?: AbortSignal;
}): Promise<GeneratedLesson> {
  if (!opts.topic.trim()) throw new Error('Describe what the lesson should teach.');
  const blocks = Math.min(MAX_GENERATED_BLOCKS, Math.max(MIN_GENERATED_BLOCKS, Math.round(opts.blocks)));
  const { data, model, usage } = await requestJson<unknown>({
    task: 'generation',
    instructions: buildInstructions({ level: opts.level, blocks, conceptName: opts.conceptName, courseName: opts.courseName }),
    messages: [{ role: 'user', content: [{ type: 'text', text: buildRequest({ topic: opts.topic, focus: opts.focus }) }] }],
    schema: { name: LESSON_JSON_SCHEMA.name, schema: LESSON_JSON_SCHEMA.schema as unknown as Record<string, unknown> },
    signal: opts.signal,
  });
  await aiUsageRepo.record(db(), 'lesson', model, usage).catch((e: unknown) => console.warn('[lessons] usage not recorded', e));
  return lessonFromAi(data);
}
