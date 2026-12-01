import type { CardDraft } from './drafts';

/**
 * Prompt, schema and result cleaning for AI card generation. Kept free of
 * native imports so it can be unit tested.
 */

export type CardStyle = 'basic' | 'cloze' | 'definitions';

export const CARD_STYLES: readonly { value: CardStyle; label: string }[] = [
  { value: 'basic', label: 'Questions' },
  { value: 'cloze', label: 'Fill in the blank' },
  { value: 'definitions', label: 'Definitions' },
];

export const MIN_CARDS = 5;
export const MAX_CARDS = 40;

/** Strict structured-output schema: every property required, no extras, nullable instead of optional. */
export const CARDS_SCHEMA = {
  name: 'flashcards',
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
          required: ['front', 'back', 'topic', 'source'],
          properties: {
            front: { type: 'string', description: 'The prompt shown first. Markdown; LaTeX math in $...$ or $$...$$.' },
            back: { type: 'string', description: 'The answer. Markdown; LaTeX math in $...$ or $$...$$.' },
            topic: { type: ['string', 'null'], description: 'Short topic name (1-4 words), or null.' },
            source: {
              type: ['string', 'null'],
              description: 'The material marker this card is based on, copied exactly, e.g. "[Lecture 4, page 12]". Null when not based on the material.',
            },
          },
        },
      },
    },
  },
} as const;

export type RawCard = { front: string; back: string; topic: string | null; source: string | null };

const STYLE_RULES: Record<CardStyle, string> = {
  basic: 'Style: question and answer. The front is a specific question; the back answers it directly in one to three sentences, a formula or a short list.',
  cloze:
    'Style: fill in the blank, written as question and answer. The front is a key statement from the material with exactly one important term, value or formula replaced by "_____". The back gives the missing part first, then the complete statement.',
  definitions:
    'Style: definitions. The front names one term, symbol or theorem (for example "Define: Nyquist rate"). The back gives a precise definition, plus the defining formula when there is one.',
};

export function buildInstructions(opts: { count: number; style: CardStyle; focus: string; hasMaterial: boolean; citationRules: string }): string {
  const focus = opts.focus.trim();
  return [
    "You write flashcards for a university student's spaced-repetition deck (FSRS).",
    `Write ${opts.count} cards. Fewer is fine only if the material does not support that many good cards; never pad with trivia.`,
    'Each card is atomic: it tests one fact, definition, formula, step or distinction, so it can be answered in a few seconds.',
    'Prefer what an exam would ask: definitions, key results and their conditions, formulas and what each symbol means, worked-method steps, common confusions.',
    'Fronts must make sense on their own without the material: name the concept, never write "according to the slide" or "in this text".',
    'Do not repeat the same fact on two cards. Do not put the answer in the question.',
    'Use Markdown. Write all mathematics in LaTeX: $...$ inline and $$...$$ for display equations. Use code blocks for code. No emoji.',
    STYLE_RULES[opts.style],
    'topic: a short topic name (one to four words) that groups related cards, or null.',
    opts.hasMaterial
      ? 'source: the exact marker (for example "[Lecture 4, page 12]") of the page the card is based on, copied from the material. Use null for a card that is not based on a specific page.'
      : 'No material was provided: write cards from standard knowledge of the topic and set source to null.',
    focus ? `The student asked to focus on: ${focus}` : '',
    opts.hasMaterial ? opts.citationRules : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildRequest(opts: { count: number; focus: string; hasMaterial: boolean }): string {
  const focus = opts.focus.trim();
  if (!opts.hasMaterial) return `Write ${opts.count} flashcards about: ${focus}`;
  return `Write ${opts.count} flashcards from the material above${focus ? `, focusing on: ${focus}` : ''}.`;
}

const MARKER = /\[[^\]]+, page \d+\]/;

/**
 * Turns the model's output into drafts: trims, drops empty or duplicate
 * cards, keeps only well-formed page markers as sources, and caps the count.
 */
export function toDrafts(data: unknown, max: number): CardDraft[] {
  const cards = (data as { cards?: unknown } | null)?.cards;
  if (!Array.isArray(cards)) throw new Error('The AI server returned no cards. Try again or select different material.');
  const seen = new Set<string>();
  const out: CardDraft[] = [];
  for (const raw of cards as Partial<RawCard>[]) {
    const front = typeof raw?.front === 'string' ? raw.front.trim() : '';
    const back = typeof raw?.back === 'string' ? raw.back.trim() : '';
    if (!front || !back || front.length > 8000 || back.length > 8000) continue;
    const key = front.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    const source = typeof raw.source === 'string' ? raw.source.trim() : '';
    const topic = typeof raw.topic === 'string' ? raw.topic.trim().slice(0, 80) : '';
    out.push({ front, back, topic: topic || null, sourceType: 'ai', sourceRef: MARKER.exec(source)?.[0] ?? null });
    if (out.length >= max) break;
  }
  if (!out.length) throw new Error('The AI server returned no usable cards. Try again or select different material.');
  return out;
}
