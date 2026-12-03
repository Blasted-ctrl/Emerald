import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import { studioRepo } from '@/database/repositories/studio';
import { loadPersonalisation } from '@/features/personal/context';
import { tutorInstructions } from '@/features/tutor/prompts';
import { isAbort, streamChat, type ContentPart } from '@/services/ai/client';
import { buildMaterial } from '@/services/ai/material';
import { mutate } from '@/stores/dataStore';
import { readableError } from '@/stores/overlayStore';

import type { StudioSource } from '../cache';
import { AUDIO_QUESTION_RULE } from '../prompts';
import { segmentContext, type AudioContent } from './script';

/**
 * Answers a question asked while an audio lesson is paused. The tutor gets
 * the transcript around the current segment and the lesson's own source
 * pages, answers in Explain mode, and the answer is kept with the lesson.
 */
export async function askAboutSegment(opts: {
  artifactId: string;
  content: AudioContent;
  sources: readonly StudioSource[];
  chapter: number;
  segment: number;
  question: string;
  courseName: string | null;
  signal?: AbortSignal;
  onDelta: (text: string) => void;
  onProgress?: (label: string | null) => void;
}): Promise<void> {
  const id = await mutate(['studio'], () =>
    studioRepo.addQuestion(db(), { artifactId: opts.artifactId, chapter: opts.chapter, segment: opts.segment, question: opts.question }),
  );
  let text = '';
  try {
    let parts: ContentPart[] = [];
    if (opts.sources.length) {
      opts.onProgress?.('Preparing the lesson sources');
      parts = (await buildMaterial([...opts.sources], opts.onProgress)).parts;
    }
    opts.onProgress?.(null);
    const excerpt = segmentContext(opts.content, opts.chapter, opts.segment);
    const result = await streamChat({
      task: 'tutor',
      instructions: `${tutorInstructions({
        mode: 'explain',
        courseName: opts.courseName,
        personal: await loadPersonalisation(db(), null),
        hasMaterial: parts.length > 0,
        today: new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
      })}\n\n${AUDIO_QUESTION_RULE}`,
      messages: [
        {
          role: 'user',
          content: [...parts, { type: 'text', text: `Audio lesson "${opts.content.title}", transcript excerpt:\n"""\n${excerpt}\n"""\n\nMy question: ${opts.question}` }],
        },
      ],
      signal: opts.signal,
      onDelta: (d) => {
        text += d;
        opts.onDelta(text);
      },
    });
    await mutate(['studio'], async () => {
      await studioRepo.finishQuestion(db(), id, { answer: result.text, status: 'complete', model: result.model });
      await aiUsageRepo.record(db(), 'audio_question', result.model, result.usage);
    });
  } catch (e) {
    const stopped = isAbort(e);
    await mutate(['studio'], () =>
      stopped && !text
        ? studioRepo.removeQuestion(db(), id)
        : studioRepo.finishQuestion(db(), id, { answer: text || readableError(e), status: stopped ? 'complete' : 'error' }),
    ).catch(() => undefined);
    if (!stopped) throw e;
  }
}
