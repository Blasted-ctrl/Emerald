/**
 * @jest-environment node
 */
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { loadConnections, loadContext, parseContext, relatedItems } from '@/features/connections/load';
import { matchConcepts, rankConcepts } from '@/features/connections/match';

import { createTestDb } from '../helpers/nodeDb';

const T = new Date(2026, 11, 3, 12).getTime();
const C = (id: string, name: string) => ({ id, name });

describe('matching concepts in text', () => {
  it('matches whole words, plurals and case, and lets longer names win', () => {
    const concepts = [C('s', 'Series'), C('t', 'Taylor series'), C('l', 'Limit'), C('x', 'ab')];
    const hits = matchConcepts(
      'Taylor Series converge inside the radius. A geometric series, two LIMITS, sublimit. ab',
      concepts,
    );
    expect(Object.fromEntries(hits)).toEqual({ t: 1, s: 1, l: 1 });
    expect(
      matchConcepts('Fourier transforms and the Fourier transform', [
        C('f', 'Fourier transform'),
      ]).get('f'),
    ).toBe(2);
    expect(matchConcepts('', concepts).size).toBe(0);
    // Regex characters in names are literal.
    expect(matchConcepts('use C++ here, not C', [C('c', 'C++')]).get('c')).toBe(1);
    expect(matchConcepts('Résonance and résonances', [C('r', 'Résonance')]).get('r')).toBe(2);
  });

  it('ranks explicit links first, then by mentions', () => {
    const names = new Map([
      ['a', 'Alpha'],
      ['b', 'Beta'],
      ['c', 'Gamma'],
    ]);
    expect(
      rankConcepts(
        ['c'],
        new Map([
          ['a', 1],
          ['b', 3],
          ['c', 9],
        ]),
        names,
        2,
      ),
    ).toEqual(['c', 'b']);
  });

  it('parses context references', () => {
    expect(parseContext('notebook:n1')).toEqual({ kind: 'notebook', id: 'n1' });
    expect(parseContext('lab:fourier-series')).toEqual({ kind: 'lab', id: 'fourier-series' });
    for (const bad of [undefined, '', 'video:1', 'notebook:', ':x'])
      expect(parseContext(bad)).toBeNull();
  });
});

describe('loading connections', () => {
  it('finds concepts in a conversation, with edges both ways and other work that mentions them', async () => {
    const db = await createTestDb();
    await db.runAsync(
      "INSERT INTO concepts (id, name, created_at, updated_at) VALUES ('k1', 'Resonance', ?, ?), ('k2', 'Impedance', ?, ?), ('k3', 'Phasor', ?, ?)",
      [T, T, T, T, T, T],
    );
    await db.runAsync(
      `INSERT INTO concept_edges (id, from_id, to_id, type, explanation, confidence, status, created_at, updated_at) VALUES
       ('e1', 'k2', 'k1', 'prerequisite_of', 'Resonance is where the reactive parts of the impedance cancel.', 0.9, 'accepted', ?, ?),
       ('e2', 'k1', 'k3', 'equivalent_representation', 'Rejected link that should not show at all.', 0.4, 'rejected', ?, ?)`,
      [T, T, T, T],
    );
    await db.runAsync(
      "INSERT INTO ai_conversations (id, title, mode, created_at, updated_at) VALUES ('c1', 'RLC question', 'explain', ?, ?), ('c2', 'Old chat about resonance', 'explain', ?, ?)",
      [T, T, T, T],
    );
    await db.runAsync(
      "INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES ('m1', 'c1', 'user', 'Why does resonance happen? And what about resonances in general?', ?)",
      [T],
    );
    await db.runAsync(
      "INSERT INTO practice_exams (id, title, created_at, updated_at) VALUES ('p1', 'Circuits quiz', ?, ?)",
      [T, T],
    );
    await db.runAsync(
      "INSERT INTO questions (id, exam_id, position, type, prompt) VALUES ('q1', 'p1', 0, 'short_answer', 'Find the resonance frequency.')",
    );

    const ctx = (await loadContext(db, { kind: 'tutor', id: 'c1' }))!;
    expect(ctx.title).toBe('RLC question');
    const [first, ...rest] = await loadConnections(db, ctx);
    expect(rest).toEqual([]);
    expect(first!.concept.name).toBe('Resonance');
    expect(first!.mentions).toBe(2);
    expect(first!.edges).toHaveLength(1);
    expect(first!.edges[0]).toMatchObject({ outgoing: false, other: { name: 'Impedance' } });
    const related = first!.related.map((r) => `${r.ref.kind}:${r.ref.id}`);
    expect(related).toEqual(expect.arrayContaining(['practice:p1', 'tutor:c2']));
    expect(related).not.toContain('tutor:c1');
    expect(related.some((r) => r.startsWith('lab:'))).toBe(true);

    expect(await loadContext(db, { kind: 'notebook', id: 'missing' })).toBeNull();
    expect(await loadContext(db, { kind: 'lab', id: 'no-such-entry' })).toBeNull();
  });

  it('links a practice exam to concepts through its question topics', async () => {
    const db = await createTestDb();
    await db.runAsync(
      "INSERT INTO courses (id, name, code, color, created_at, updated_at) VALUES ('c', 'Calculus', 'M1', '#10B981', ?, ?)",
      [T, T],
    );
    await db.runAsync(
      "INSERT INTO topics (id, course_id, name, created_at) VALUES ('t1', 'c', 'Integration by parts', ?)",
      [T],
    );
    await db.runAsync(
      "INSERT INTO concepts (id, course_id, topic_id, name, created_at, updated_at) VALUES ('k1', 'c', 't1', 'Integration by parts', ?, ?)",
      [T, T],
    );
    await db.runAsync(
      "INSERT INTO practice_exams (id, course_id, title, created_at, updated_at) VALUES ('p1', 'c', 'Quiz', ?, ?)",
      [T, T],
    );
    await db.runAsync(
      "INSERT INTO questions (id, exam_id, topic_id, position, type, prompt) VALUES ('q1', 'p1', 't1', 0, 'math', 'Evaluate the integral of x e^x.')",
    );
    const ctx = (await loadContext(db, { kind: 'practice', id: 'p1' }))!;
    expect(ctx.explicit).toEqual(['k1']);
    const [c] = await loadConnections(db, ctx);
    expect(c).toMatchObject({ concept: { id: 'k1' }, mentions: 0 });
  });
});

describe('related items', () => {
  it('needs the concept name as a whole word, not inside another word', async () => {
    const db = await createTestDb();
    await db.runAsync("INSERT INTO concepts (id, name, created_at, updated_at) VALUES ('k1', 'Rate', ?, ?)", [T, T]);
    await db.runAsync(
      "INSERT INTO ai_conversations (id, title, mode, created_at, updated_at) VALUES ('c1', 'Chat one', 'explain', ?, ?), ('c2', 'Chat two', 'explain', ?, ?)",
      [T, T, T, T],
    );
    await db.runAsync(
      "INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES ('m1', 'c1', 'user', 'How do rates of change work?', ?), ('m2', 'c2', 'user', 'Integrate this by parts.', ?)",
      [T, T],
    );
    const [concept] = await knowledgeRepo.listConcepts(db);
    const items = await relatedItems(db, concept!, { kind: 'concept', id: 'k1' });
    expect(items.map((i) => i.ref)).toEqual([{ kind: 'tutor', id: 'c1' }]);
  });
});
