import { db } from '@/database/client';
import { aiUsageRepo } from '@/database/repositories/aiUsage';
import type { Conversation, TutorMessage } from '@/database/repositories/tutor';
import { openCardDrafts } from '@/features/flashcards/drafts';
import { requestJson } from '@/services/ai/client';
import { mutate } from '@/stores/dataStore';

type GeneratedCards = { cards: { front: string; back: string; topic: string | null }[] };

const CARD_SCHEMA = {
  name: 'flashcards_from_answer',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['cards'],
    properties: {
      cards: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['front', 'back', 'topic'],
          properties: {
            front: { type: 'string' },
            back: { type: 'string' },
            topic: { type: ['string', 'null'] },
          },
        },
      },
    },
  },
} as const;

/**
 * Turns a tutor answer into draft flashcards. Only the answer text is sent
 * (no attached material); the drafts open for review before anything is saved.
 */
export async function makeCardsFromAnswer(message: TutorMessage, conversation: Conversation): Promise<void> {
  const result = await requestJson<GeneratedCards>({
    model: 'fast',
    task: 'generation',
    instructions: [
      'You turn a tutor explanation into high-quality spaced-repetition flashcards for a university student.',
      'Make 3 to 12 atomic cards: one fact, definition, formula or step per card. Questions must make sense on their own without the explanation. Prefer "why" and "how" questions over trivia. Keep backs short.',
      'Use Markdown and LaTeX ($...$ inline, $$...$$ display) exactly as needed. Do not invent facts that are not in the text. topic is a 1–4 word topic label, or null.',
    ].join('\n'),
    messages: [{ role: 'user', content: [{ type: 'text', text: message.content }] }],
    schema: { name: CARD_SCHEMA.name, schema: CARD_SCHEMA.schema as unknown as Record<string, unknown> },
  });
  await mutate(['flashcards'], () => aiUsageRepo.record(db(), 'cards', result.model, result.usage));
  const cards = result.data.cards.filter((c) => c.front.trim() && c.back.trim());
  if (!cards.length) throw new Error('No flashcards could be made from that answer.');
  openCardDrafts(
    cards.map((c) => ({ front: c.front, back: c.back, topic: c.topic, sourceType: 'tutor' as const, sourceRef: conversation.id })),
    { courseId: conversation.courseId },
  );
}
