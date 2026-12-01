/**
 * @jest-environment node
 */
import { buildInstructions, buildRequest, CARDS_SCHEMA, toDrafts } from '@/features/flashcards/generatePrompt';
import { nothingDueReason } from '@/features/flashcards/format';
import { newSrsState, CardState } from '@/features/flashcards/srs';
import type { Flashcard } from '@/database/repositories/flashcards';

type SchemaNode = { type?: unknown; properties?: Record<string, SchemaNode>; required?: string[]; additionalProperties?: boolean; items?: SchemaNode };

function assertStrict(node: SchemaNode, path = 'root') {
  if (node.properties) {
    expect({ path, required: [...(node.required ?? [])].sort() }).toEqual({ path, required: Object.keys(node.properties).sort() });
    expect({ path, additionalProperties: node.additionalProperties }).toEqual({ path, additionalProperties: false });
    for (const [k, v] of Object.entries(node.properties)) assertStrict(v, `${path}.${k}`);
  }
  if (node.items) assertStrict(node.items, `${path}[]`);
}

describe('card generation prompt', () => {
  it('uses a strict schema', () => {
    assertStrict(CARDS_SCHEMA.schema as unknown as SchemaNode);
  });

  it('includes citation rules only with material, and the focus', () => {
    const withMaterial = buildInstructions({ count: 12, style: 'cloze', focus: 'Bode plots', hasMaterial: true, citationRules: 'CITE-RULES' });
    expect(withMaterial).toContain('12 cards');
    expect(withMaterial).toContain('CITE-RULES');
    expect(withMaterial).toContain('Bode plots');
    expect(withMaterial).toContain('_____');
    expect(withMaterial).toMatch(/LaTeX/);
    const without = buildInstructions({ count: 5, style: 'basic', focus: 'Bode plots', hasMaterial: false, citationRules: 'CITE-RULES' });
    expect(without).not.toContain('CITE-RULES');
    expect(buildRequest({ count: 5, focus: 'Bode plots', hasMaterial: false })).toContain('Bode plots');
  });

  it('cleans the result into drafts', () => {
    const drafts = toDrafts(
      {
        cards: [
          { front: ' What is $H(s)$? ', back: 'The transfer function', topic: ' Systems ', source: '[Lecture 4, page 12] (scanned page, sent as an image)' },
          { front: 'what is  $H(s)$?', back: 'duplicate', topic: null, source: null },
          { front: '', back: 'no front', topic: null, source: null },
          { front: 'Pole', back: 'A root of the denominator', topic: '', source: 'page 3' },
          { front: 'Zero', back: 'A root of the numerator', topic: null, source: null },
        ],
      },
      2,
    );
    expect(drafts).toEqual([
      { front: 'What is $H(s)$?', back: 'The transfer function', topic: 'Systems', sourceType: 'ai', sourceRef: '[Lecture 4, page 12]' },
      { front: 'Pole', back: 'A root of the denominator', topic: null, sourceType: 'ai', sourceRef: null },
    ]);
    expect(() => toDrafts({ cards: [] }, 5)).toThrow(/no usable cards/);
    expect(() => toDrafts(null, 5)).toThrow(/no cards/);
  });
});

describe('nothingDueReason', () => {
  const NOW = 1_800_000_000_000;
  const card = (state: number, dueAt: number, suspended = false): Flashcard => ({
    ...newSrsState(NOW),
    state,
    dueAt,
    suspended,
    id: String(Math.random()),
    deckId: 'd',
    front: 'f',
    back: 'b',
    frontImage: null,
    backImage: null,
    topic: null,
    sourceType: 'manual',
    sourceRef: null,
    createdAt: NOW,
    updatedAt: NOW,
  });
  const none = { learning: 0, review: 0, fresh: 0, total: 0 };

  it('explains why nothing is due', () => {
    expect(nothingDueReason([], { ...none, total: 1, fresh: 1 }, NOW)).toBeNull();
    expect(nothingDueReason([], none, NOW)).toMatch(/Add cards/);
    expect(nothingDueReason([card(CardState.New, NOW, true)], none, NOW)).toMatch(/suspended/);
    expect(nothingDueReason([card(CardState.Review, NOW + 3 * 3_600_000)], none, NOW)).toBe('Next card due in 3h');
    expect(nothingDueReason([card(CardState.New, NOW)], none, NOW)).toMatch(/new cards are done/);
  });
});
