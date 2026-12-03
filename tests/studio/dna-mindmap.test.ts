/**
 * @jest-environment node
 */
import { diagnoseComponent, diagnoseDna, learningOrder, matchConcept, type ConceptFacts } from '@/features/studio/dna/diagnose';
import { layoutMindMap, MIND_LAYOUT, wrapLabel } from '@/features/studio/mindmap/layout';
import type { DnaComponent } from '@/features/studio/validate/explore';
import type { MindNode } from '@/features/studio/validate/read';

const comp = (name: string, dependsOn: string[] = [], conceptId: string | null = null): DnaComponent => ({ name, role: '', dependsOn, conceptId, check: 'Q?', checkAnswer: 'A' });
const fact = (patch: Partial<ConceptFacts> & { id: string; name: string }): ConceptFacts => ({ level: 'unexplored', pKnown: null, evidenceCount: 0, openMistakes: 0, ...patch });

describe('Concept DNA diagnosis', () => {
  const concepts = [
    fact({ id: 'c1', name: 'Matrix multiplication', level: 'proficient', pKnown: 0.9, evidenceCount: 6 }),
    fact({ id: 'c2', name: 'Determinant', level: 'introduced', pKnown: 0.3, evidenceCount: 3 }),
    fact({ id: 'c3', name: 'Null space', level: 'recognized', pKnown: 0.6, evidenceCount: 2 }),
    fact({ id: 'c4', name: 'Row reduction', level: 'applied', pKnown: 0.95, evidenceCount: 4, openMistakes: 1 }),
    fact({ id: 'c5', name: 'Vectors' }),
  ];

  it('matches by the given id first, then by exact name ignoring case and punctuation', () => {
    expect(matchConcept(comp('Anything', [], 'c2'), concepts)?.id).toBe('c2');
    expect(matchConcept(comp('matrix-multiplication'), concepts)?.id).toBe('c1');
    expect(matchConcept(comp('Matrix'), concepts)).toBeNull();
  });

  it('never treats unassessed as weak', () => {
    expect(diagnoseComponent(comp('X'), null).status).toBe('unassessed');
    expect(diagnoseComponent(comp('Vectors'), concepts[4]!).status).toBe('unassessed');
  });

  it('reviews open mistakes and low p(known), skips what is solid', () => {
    expect(diagnoseComponent(comp('Row reduction'), concepts[3]!).status).toBe('review');
    expect(diagnoseComponent(comp('Determinant'), concepts[1]!).status).toBe('review');
    expect(diagnoseComponent(comp('Matrix multiplication'), concepts[0]!).status).toBe('solid');
    expect(diagnoseComponent(comp('Null space'), concepts[2]!).status).toBe('partial');
    expect(diagnoseComponent(comp('A'), fact({ id: 'z', name: 'A', level: 'applied', pKnown: 0.75, evidenceCount: 2 })).status).toBe('solid');
    expect(diagnoseComponent(comp('A'), fact({ id: 'z', name: 'A', level: 'applied', pKnown: 0.6, evidenceCount: 2 })).status).toBe('partial');
  });

  it('orders dependencies first and splits the plan', () => {
    const components = [comp('Eigenvalues', ['Determinant', 'Null space']), comp('Determinant', ['Matrix multiplication']), comp('Null space', ['Row reduction']), comp('Matrix multiplication'), comp('Row reduction'), comp('Vectors')];
    expect(learningOrder(components).map((c) => c.name)).toEqual(['Matrix multiplication', 'Determinant', 'Row reduction', 'Null space', 'Eigenvalues', 'Vectors']);
    const plan = diagnoseDna({ components }, concepts);
    expect(plan.skip.map((d) => d.component.name)).toEqual(['Matrix multiplication']);
    expect(plan.review.map((d) => d.component.name)).toEqual(['Determinant', 'Row reduction']);
    expect(plan.check.map((d) => d.component.name)).toEqual(['Null space', 'Eigenvalues', 'Vectors']);
  });

  it('survives a loop in unvalidated input', () => {
    expect(learningOrder([comp('A', ['B']), comp('B', ['A'])]).map((c) => c.name)).toEqual(['B', 'A']);
  });
});

describe('mind map layout', () => {
  const leaf = (id: string): MindNode => ({ id, label: id, note: '', children: [] });
  const root: MindNode = { id: 'r', label: 'Root', note: '', children: [{ id: 'a', label: 'A', note: '', children: [leaf('a1'), leaf('a2'), leaf('a3')] }, leaf('b')] };

  it('gives every leaf its own row and centres parents on their children', () => {
    const l = layoutMindMap(root);
    const at = (id: string) => l.nodes.find((n) => n.id === id)!;
    const pitch = MIND_LAYOUT.nodeHeight + MIND_LAYOUT.rowGap;
    expect(at('a1').y).toBe(MIND_LAYOUT.padding);
    expect(at('a3').y - at('a1').y).toBe(2 * pitch);
    expect(at('a').y).toBe(at('a2').y);
    expect(at('b').y).toBe(at('a3').y + pitch);
    expect(at('r').y).toBe((at('a').y + at('b').y) / 2);
    expect(at('a1').x).toBeGreaterThan(at('a').x);
    expect(l.edges).toHaveLength(5);
    expect(l.height).toBe(MIND_LAYOUT.padding * 2 + 4 * pitch - MIND_LAYOUT.rowGap);
    expect(l.width).toBe(MIND_LAYOUT.padding * 2 + 3 * MIND_LAYOUT.nodeWidth + 2 * MIND_LAYOUT.columnGap);
  });

  it('wraps labels to two lines', () => {
    expect(wrapLabel('Short')).toEqual(['Short']);
    expect(wrapLabel('Discrete Fourier transform of a sampled signal', 20)).toEqual(['Discrete Fourier', 'transform of a samp…']);
  });
});
