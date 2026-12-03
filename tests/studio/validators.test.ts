/**
 * @jest-environment node
 */
import { ANY_CONCEPT, readContent, toRaw, validateContent, type StudioContent } from '@/features/studio/content';
import type { StudioKind } from '@/features/studio/kinds';
import { DEFAULT_SETTINGS } from '@/features/studio/settings';
import { citableIndex, citations, cleanText, Problems } from '@/features/studio/validate/common';
import { withoutLongCode } from '@/features/studio/validate/explore';
import { cleanLatex } from '@/features/studio/validate/read';

import { AUDIO, COMPARISON, DNA, FAQ, FORMULAS, GLOSSARY, GUIDE, MIND_MAP, PROJECT, REVERSE, SOURCES, TRANSLATOR, WHAT_IF } from './fixtures';

const ctx = { sources: SOURCES, settings: { ...DEFAULT_SETTINGS, audioStyle: 'discussion' as const }, conceptIds: new Set(['c-decay', 'c-matmul']) };

function ok<K extends StudioKind>(kind: K, raw: unknown) {
  const r = validateContent(kind, raw, ctx);
  if (!r.ok) throw new Error(`${kind} failed: ${r.errors.join('; ')}`);
  return r as { ok: true; value: Extract<StudioContent, { kind: K }>; warnings: string[] };
}

describe('common helpers', () => {
  it('strips control characters and caps length with an ellipsis', () => {
    expect(cleanText('a\u0000b\u0007c\nd', 100)).toBe('abc\nd');
    expect(cleanText('x'.repeat(50), 10)).toHaveLength(10);
    expect(cleanText(42, 10)).toBe('');
  });

  it('keeps only citations of pages that were sent', () => {
    const p = new Problems();
    const index = citableIndex(SOURCES);
    const out = citations(
      p,
      [
        { source: 'Signals and Systems', page: 1 },
        { source: 'signals and systems', page: 1 },
        { source: 'Signals and Systems', page: 4 },
        { source: 'Lecture notes', page: 5 },
        { source: 'Lecture notes', page: 2 },
        { source: 'Other', page: 1 },
        'junk',
      ],
      index,
    );
    expect(out).toEqual([
      { source: 'Signals and Systems', page: 1 },
      { source: 'Lecture notes', page: 5 },
    ]);
    expect(p.warnings.length).toBe(1);
  });

  it('removes all citations when no material was sent', () => {
    const r = validateContent('guide', GUIDE, { ...ctx, sources: [] });
    expect(r.ok && r.value.kind === 'guide' && r.value.data.sections.every((s) => s.citations.length === 0)).toBe(true);
  });
});

describe('revision outputs', () => {
  it('validates a study guide and drops sections without a heading', () => {
    const { value, warnings } = ok('guide', GUIDE);
    expect(value.data.sections.map((s) => s.heading)).toEqual(['Key idea', 'Coefficients']);
    expect(value.data.sections[0]!.citations).toEqual([{ source: 'Signals and Systems', page: 2 }]);
    expect(value.data.sections[1]!.citations).toEqual([]);
    expect(warnings.join(' ')).toMatch(/citations/);
  });

  it('rejects a guide without sections or title', () => {
    expect(validateContent('guide', { title: '', sections: [] }, ctx).ok).toBe(false);
    expect(validateContent('guide', 'not an object', ctx).ok).toBe(false);
  });

  it('cleans LaTeX and refuses formulas that would break out of the maths', () => {
    expect(cleanLatex('$$a+b$$')).toBe('a+b');
    expect(cleanLatex('\\(x\\)')).toBe('x');
    expect(cleanLatex('a $ b')).toBe('');
    expect(cleanLatex('x < 1')).toBe('x < 1');
    const { value, warnings } = ok('formula_sheet', FORMULAS);
    const names = value.data.sections[0]!.formulas.map((f) => f.name);
    expect(names).toEqual(['Natural frequency', 'Damping']);
    expect(value.data.sections[0]!.formulas[0]!.latex).toBe('\\omega_0 = \\frac{1}{\\sqrt{LC}}');
    expect(value.data.sections[0]!.formulas[0]!.variables[1]!.unit).toBeNull();
    expect(warnings.join(' ')).toMatch(/not valid LaTeX/);
  });

  it('sorts glossary terms and drops duplicates and blanks', () => {
    const { value } = ok('glossary', GLOSSARY);
    expect(value.data.terms.map((t) => t.term)).toEqual(['alias', 'Zeta']);
  });

  it('validates an FAQ', () => {
    expect(ok('faq', FAQ).value.data.items).toHaveLength(1);
    expect(validateContent('faq', { title: 'x', items: [{ question: 'q', answer: '' }] }, ctx).ok).toBe(false);
  });

  it('builds a mind map tree: one root, orphans attached to it, loops dropped', () => {
    const { value, warnings } = ok('mind_map', MIND_MAP);
    const root = value.data.root;
    expect(root.label).toBe('Sampling');
    expect(root.children.map((c) => c.id)).toEqual(['a', 'b', 'orphan']);
    expect(root.children[1]!.children.map((c) => c.id)).toEqual(['c']);
    const all: string[] = [];
    const walk = (n: typeof root) => {
      all.push(n.id);
      n.children.forEach(walk);
    };
    walk(root);
    expect(all).not.toContain('x');
    expect(warnings.join(' ')).toMatch(/loop|attached/);
  });

  it('caps a mind map at 60 ideas', () => {
    const nodes = [{ id: 'r', label: 'Root', parentId: null, note: '' }, ...Array.from({ length: 100 }, (_, i) => ({ id: `n${i}`, label: `Idea ${i}`, parentId: 'r', note: '' }))];
    const { value, warnings } = ok('mind_map', { title: 'Big', nodes });
    expect(value.data.root.children.length).toBe(59);
    expect(warnings.join(' ')).toMatch(/trimmed/);
  });

  it('pads ragged comparison rows and needs two items', () => {
    const { value, warnings } = ok('comparison', COMPARISON);
    expect(value.data.rows[1]!.cells).toEqual(['Yes, unweighted', '']);
    expect(warnings.join(' ')).toMatch(/gaps/);
    expect(validateContent('comparison', { ...COMPARISON, items: ['Only one'] }, ctx).ok).toBe(false);
  });
});

describe('explore outputs', () => {
  it('accepts a Lab visualisation only through the Lab validator', () => {
    const { value } = ok('translator', TRANSLATOR);
    const kinds = value.data.representations.map((r) => r.kind);
    expect(kinds).toEqual(['verbal', 'symbolic', 'graphical', 'analogy']);
    expect(value.data.representations[2]!.visualization?.type).toBe('function-plot');
    expect(value.data.omitted).toEqual([{ kind: 'numerical', reason: 'Not useful here.' }]);
    expect(value.data.translations).toHaveLength(1);
    expect(value.data.conceptId).toBe('c-decay');

    const bad = structuredClone(TRANSLATOR);
    bad.representations[2]!.visualizationJson = JSON.stringify({ version: 1, type: 'function-plot', title: 'x', expressions: ['alert(1)'], variables: [], ranges: { x: { min: 0, max: 1 }, y: { min: 0, max: 1 } } });
    const r = ok('translator', bad);
    expect(r.value.data.representations[2]!.visualization).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/Lab checks/);

    const notJson = structuredClone(TRANSLATOR);
    notJson.representations[2]!.visualizationJson = '<script>';
    expect(ok('translator', notJson).value.data.representations[2]!.visualization).toBeNull();
  });

  it('drops concept ids the model was not given', () => {
    expect(ok('translator', { ...TRANSLATOR, conceptId: 'invented' }).value.data.conceptId).toBeNull();
    expect(ok('project', PROJECT).value.data.conceptId).toBeNull();
  });

  it('needs two meaningful representations', () => {
    expect(validateContent('translator', { ...TRANSLATOR, representations: TRANSLATOR.representations.slice(0, 1) }, ctx).ok).toBe(false);
  });

  it('removes long code from projects and normalises checks', () => {
    const { value, warnings } = ok('project', PROJECT);
    const [first, second, third] = value.data.milestones;
    expect(first!.instructions).toContain('```cpp');
    expect(second!.instructions).not.toContain('line 19');
    expect(second!.instructions).toMatch(/write this part yourself/);
    expect(first!.tests[0]).toEqual({ kind: 'numeric', description: 'Print forward(sin, 1, 1e-5)', input: 'h = 1e-5', expected: '0.5403', tolerance: 0.001 });
    expect(first!.tests[1]!.kind).toBe('check');
    expect(third!.tests[0]!.expected).toBe('');
    expect(value.data.labExperimentId).toBe('function-plot');
    expect(warnings.join(' ')).toMatch(/solution/);
  });

  it('keeps short starter code', () => {
    expect(withoutLongCode('```c\nint main();\n```').removed).toBe(0);
  });

  it('validates reverse engineering and What if, dropping unknown Lab ids', () => {
    expect(ok('reverse', REVERSE).value.data.labExperimentId).toBe('lru');
    const w = ok('what_if', WHAT_IF).value.data;
    expect(w.labExperimentId).toBeNull();
    expect(w.scenarios[1]!.kind).toBe('parameter');
    expect(validateContent('reverse', { ...REVERSE, stages: REVERSE.stages.slice(0, 1) }, ctx).ok).toBe(false);
  });

  it('turns Concept DNA dependencies into a DAG', () => {
    const { value, warnings } = ok('dna', DNA);
    const by = new Map(value.data.components.map((c) => [c.name, c]));
    expect(by.get('Characteristic polynomial')!.dependsOn).toEqual(['Determinant', 'Eigen spaces']);
    // Eigen spaces → Characteristic polynomial would close a loop; the unknown name is dropped too.
    expect(by.get('Eigen spaces')!.dependsOn).toEqual([]);
    expect(by.get('Matrix multiplication')!.conceptId).toBe('c-matmul');
    expect(warnings.join(' ')).toMatch(/circle/);
  });
});

describe('audio scripts', () => {
  it('uses fixed generic speaker names and drops lines that are only symbols', () => {
    const { value, warnings } = ok('audio', AUDIO);
    expect(value.data.speakers.map((s) => s.name)).toEqual(['Teacher', 'Student']);
    expect(value.data.chapters).toHaveLength(2);
    expect(value.data.chapters[1]!.segments[0]!.say).toBe('Frequencies above half the rate fold back. is the limit.');
    expect(value.data.chapters[0]!.segments[1]!.checkpoint).toMatch(/too slowly/);
    expect(warnings.join(' ')).toMatch(/spoken/);
  });

  it('turns every speaker into the teacher when the format has one voice', () => {
    const r = validateContent('audio', AUDIO, { ...ctx, settings: DEFAULT_SETTINGS });
    expect(r.ok && r.value.kind === 'audio' && r.value.data.chapters.every((c) => c.segments.every((s) => s.speaker === 'a'))).toBe(true);
  });
});

describe('stored content', () => {
  const all: [StudioKind, unknown][] = [
    ['guide', GUIDE],
    ['formula_sheet', FORMULAS],
    ['glossary', GLOSSARY],
    ['faq', FAQ],
    ['mind_map', MIND_MAP],
    ['comparison', COMPARISON],
    ['audio', AUDIO],
    ['translator', TRANSLATOR],
    ['project', PROJECT],
    ['reverse', REVERSE],
    ['what_if', WHAT_IF],
    ['dna', DNA],
  ];

  it.each(all)('%s survives being stored and validated again unchanged', (kind, raw) => {
    const first = ok(kind, raw).value;
    const json = JSON.stringify(toRaw(first));
    const again = readContent(kind, json, { sources: ctx.sources, settings: ctx.settings });
    expect(again).toEqual(first);
  });

  it('returns null for stored content that is no longer valid', () => {
    expect(readContent('guide', '{not json', { sources: [], settings: DEFAULT_SETTINGS })).toBeNull();
    expect(readContent('faq', JSON.stringify({ title: 'x', items: [] }), { sources: [], settings: DEFAULT_SETTINGS })).toBeNull();
  });

  it('accepts any concept id when re-reading', () => {
    expect(ANY_CONCEPT.has('anything')).toBe(true);
  });
});
