/**
 * @jest-environment node
 */
import { drillsRepo } from '@/database/repositories/drills';
import { knowledgeRepo } from '@/database/repositories/knowledge';
import { graphItem, LITERACY_CATEGORIES, LITERACY_ITEMS, seededRandom } from '@/features/drills/literacy';
import {
  buildSession,
  expectedText,
  parseNumber,
  recognitionVsExecution,
  scoreChoice,
  scoreEstimate,
  scoreNumeric,
  scoreStrategy,
} from '@/features/drills/scoring';
import { STRATEGY_FAMILIES, STRATEGY_ITEMS } from '@/features/drills/strategy';
import type { EstimateItem, NumericItem } from '@/features/drills/types';

import { createTestDb } from '../helpers/nodeDb';
import { ev } from '../knowledge/helpers';

describe('item banks', () => {
  it('have unique ids, valid answers and a category that exists', () => {
    const all = [...STRATEGY_ITEMS, ...LITERACY_ITEMS];
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    const strategyCats = new Set(STRATEGY_FAMILIES.map((f) => f.id));
    const literacyCats = new Set(LITERACY_CATEGORIES.map((c) => c.id));
    for (const i of STRATEGY_ITEMS) {
      expect(strategyCats.has(i.category)).toBe(true);
      expect(i.answer).toBeGreaterThanOrEqual(0);
      expect(i.answer).toBeLessThan(i.options.length);
      expect(i.cues?.length).toBeGreaterThan(0);
    }
    for (const i of LITERACY_ITEMS) {
      expect(literacyCats.has(i.category)).toBe(true);
      if (i.kind === 'choice') expect(i.options[i.answer]).toBeDefined();
      if (i.kind === 'estimate') expect(i.answer).toBeGreaterThan(0);
    }
    // Every family and every non-generated category has items.
    for (const f of STRATEGY_FAMILIES) expect(STRATEGY_ITEMS.some((i) => i.category === f.id)).toBe(true);
    for (const c of LITERACY_CATEGORIES) if (c.id !== 'graphs') expect(LITERACY_ITEMS.some((i) => i.category === c.id)).toBe(true);
  });

  it('generates graph items whose stated answer matches the plotted curve', () => {
    const rand = seededRandom(7);
    for (let n = 0; n < 60; n++) {
      const g = graphItem(rand);
      expect(g.graph).toBeDefined();
      const pts = g.graph!.points;
      if (g.id.startsWith('g-slope')) {
        const a = pts[0]!;
        const b = pts[pts.length - 1]!;
        expect((b.y - a.y) / (b.x - a.x)).toBeCloseTo((g as NumericItem).answer, 9);
      }
      if (g.id.startsWith('g-min')) {
        const lowest = pts.reduce((m, p) => (p.y < m.y ? p : m));
        expect(lowest.x).toBeCloseTo((g as NumericItem).answer, 6);
      }
      if (g.id.startsWith('g-int')) {
        const a = pts[0]!;
        const b = pts[1]!;
        expect(a.y + ((0 - a.x) * (b.y - a.y)) / (b.x - a.x)).toBeCloseTo((g as NumericItem).answer, 9);
      }
    }
  });
});

describe('scoring', () => {
  it('parses typed numbers in common forms', () => {
    expect(parseNumber('0.25')).toBe(0.25);
    expect(parseNumber('0,25')).toBe(0.25);
    expect(parseNumber('-3')).toBe(-3);
    expect(parseNumber('−3')).toBe(-3);
    expect(parseNumber('1/4')).toBe(0.25);
    expect(parseNumber('3e8')).toBe(3e8);
    expect(parseNumber('3 × 10^8')).toBe(3e8);
    expect(parseNumber('2*10^-3')).toBeCloseTo(0.002, 12);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('1/0')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });

  it('scores numeric answers within the tolerance only', () => {
    const item: NumericItem = { id: 'x', kind: 'numeric', category: 'units', prompt: '', explanation: '', answer: 20, tolerance: 0.01 };
    expect(scoreNumeric(item, 20.005)).toBe(1);
    expect(scoreNumeric(item, 20.02)).toBe(0);
    expect(scoreNumeric(item, null)).toBe(0);
  });

  it('gives estimates full credit within the factor and half within its square', () => {
    const item: EstimateItem = { id: 'e', kind: 'estimate', category: 'estimation', prompt: '', explanation: '', answer: 1000, factor: 3, unit: 'J' };
    expect(scoreEstimate(item, 2500)).toBe(1);
    expect(scoreEstimate(item, 400)).toBe(1);
    expect(scoreEstimate(item, 8000)).toBe(0.5);
    expect(scoreEstimate(item, 100)).toBe(0);
    expect(scoreEstimate(item, -1000)).toBe(0);
    expect(expectedText(item)).toBe('about 1000 J');
    expect(expectedText({ ...item, answer: 3.16e7 })).toBe('about 3.2 × 10^7 J');
    expect(expectedText({ ...item, answer: 1e-3 })).toBe('about 1 × 10^-3 J');
  });

  it('rewards a justified method choice, not a lucky pick', () => {
    expect(scoreStrategy(true, 'yes')).toBe(1);
    expect(scoreStrategy(true, 'partly')).toBeGreaterThanOrEqual(0.8);
    expect(scoreStrategy(true, 'skipped')).toBeLessThan(0.8);
    expect(scoreStrategy(true, 'no')).toBeLessThan(0.8);
    expect(scoreStrategy(false, 'yes')).toBe(0);
    expect(scoreChoice(STRATEGY_ITEMS[0]!, STRATEGY_ITEMS[0]!.answer)).toBe(1);
    expect(scoreChoice(STRATEGY_ITEMS[0]!, null)).toBe(0);
  });
});

describe('sessions', () => {
  it('is reproducible from its seed and interleaves categories', () => {
    const a = buildSession({ kind: 'strategy', categories: ['integration', 'odes'], length: 6, seed: 42 });
    const b = buildSession({ kind: 'strategy', categories: ['integration', 'odes'], length: 6, seed: 42 });
    expect(a.map((i) => i.id)).toEqual(b.map((i) => i.id));
    expect(a).toHaveLength(6);
    for (let i = 1; i < a.length; i++) expect(a[i]!.category).not.toBe(a[i - 1]!.category);
    expect(new Set(a.map((i) => i.id)).size).toBe(6);
  });

  it('uses every category when none is chosen and stops when the bank runs out', () => {
    const mixed = buildSession({ kind: 'literacy', categories: [], length: 10, seed: 1 });
    expect(new Set(mixed.map((i) => i.category)).size).toBe(Math.min(10, LITERACY_CATEGORIES.length));
    const small = buildSession({ kind: 'strategy', categories: ['algebra'], length: 50, seed: 3 });
    expect(small).toHaveLength(STRATEGY_ITEMS.filter((i) => i.category === 'algebra').length);
    const graphs = buildSession({ kind: 'literacy', categories: ['graphs'], length: 5, seed: 9 });
    expect(graphs).toHaveLength(5);
    expect(graphs.every((g) => g.graph)).toBe(true);
  });
});

describe('recognition versus execution', () => {
  it('compares strategy and procedure evidence and notes a clear gap', () => {
    const split = recognitionVsExecution([
      ev({ kind: 'strategy', outcome: 1 }),
      ev({ kind: 'strategy', outcome: 1 }),
      ev({ kind: 'procedure', outcome: 0.2 }),
      ev({ kind: 'procedure', outcome: 0.4 }),
      ev({ kind: 'recall', outcome: 0 }),
    ]);
    expect(split.recognition).toEqual({ count: 2, mean: 1 });
    expect(split.execution.count).toBe(2);
    expect(split.execution.mean).toBeCloseTo(0.3, 9);
    expect(split.note).toMatch(/carry it out/);
    expect(recognitionVsExecution([ev({ kind: 'strategy' })]).note).toBeNull();
    const reverse = recognitionVsExecution([ev({ kind: 'strategy', outcome: 0 }), ev({ kind: 'strategy', outcome: 0.2 }), ev({ kind: 'procedure' }), ev({ kind: 'procedure' })]);
    expect(reverse.note).toMatch(/choosing is the weaker step/);
  });
});

describe('drill storage and evidence', () => {
  it('records strategy attempts as strategy evidence, separately from execution', async () => {
    const db = await createTestDb();
    const conceptId = await knowledgeRepo.createConcept(db, { name: 'Integration techniques', description: '', domain: '', courseId: null, topicId: null });
    const item = STRATEGY_ITEMS.find((i) => i.category === 'integration')!;
    const r = await drillsRepo.record(
      db,
      { drill: 'strategy', category: 'integration', itemId: item.id, prompt: item.prompt, response: 'Substitution', expected: 'Substitution', outcome: 1, justification: 'inner derivative', justified: true, topicName: 'Integration techniques' },
      1000,
    );
    expect(r.concepts).toEqual([conceptId]);
    // A literacy drill with no matching concept is stored without evidence.
    const lit = await drillsRepo.record(db, { drill: 'literacy', category: 'units', itemId: 'un-1', prompt: 'p', response: '20', expected: '20 m/s', outcome: 1, topicName: 'Units' }, 2000);
    expect(lit.concepts).toEqual([]);
    await knowledgeRepo.addEvidence(db, { conceptId, sourceKind: 'manual', occurredAt: 3000, outcome: 0.5, independent: true, hintsUsed: 0, kind: 'procedure', difficulty: null, confidence: null, delayDays: null }, 3000);

    const evidence = await knowledgeRepo.listEvidence(db, { conceptId });
    expect(evidence.map((e) => [e.kind, e.sourceKind, e.sourceId])).toEqual([
      ['strategy', 'self_check', `drill:${r.id}`],
      ['procedure', 'manual', null],
    ]);
    const split = recognitionVsExecution(evidence);
    expect(split.recognition.count).toBe(1);
    expect(split.execution.count).toBe(1);

    const stats = await drillsRepo.stats(db, 'strategy');
    expect(stats).toEqual([{ category: 'integration', attempts: 1, mean: 1, recentMean: null, lastAt: 1000 }]);
    expect((await drillsRepo.recent(db, 'strategy'))[0]).toMatchObject({ itemId: item.id, justified: true, conceptId });

    // A chosen concept wins over name matching; clearing removes the evidence too.
    const other = await knowledgeRepo.createConcept(db, { name: 'Calculus', description: '', domain: '', courseId: null, topicId: null });
    const chosen = await drillsRepo.record(db, { drill: 'strategy', category: 'integration', itemId: item.id, prompt: 'p', response: 'x', expected: 'y', outcome: 0, conceptId: other, topicName: 'Integration techniques' }, 4000);
    expect(chosen.concepts).toEqual([other]);
    expect(await drillsRepo.clear(db, 'strategy')).toBe(2);
    expect((await knowledgeRepo.listEvidence(db)).map((e) => e.kind)).toEqual(['procedure']);
  });

  it('rejects invalid outcomes', async () => {
    const db = await createTestDb();
    await expect(drillsRepo.record(db, { drill: 'literacy', category: 'units', itemId: 'x', prompt: '', response: '', expected: '', outcome: 2 })).rejects.toThrow(/between 0 and 1/);
  });
});
