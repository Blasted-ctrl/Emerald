import { CATALOGUE } from '@/features/lab/catalogue';
import { validateVisualization, withVariable } from '@/features/lab/schema';
import { compareSummaries, summarizeVisualization } from '@/features/lab/summary';

const create = (id: string) => CATALOGUE.find((e) => e.id === id)!.create();
const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

describe('summarizeVisualization', () => {
  it('summarises every catalogue entry without throwing, and every entry validates', () => {
    for (const e of CATALOGUE) {
      const viz = e.create();
      expect(validateVisualization(viz).ok).toBe(true);
      const rows = summarizeVisualization(viz);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(typeof r.label).toBe('string');
        expect(typeof r.value).toBe('string');
      }
    }
  });

  it('reports engine results: LRU counts and sorting swaps', () => {
    const lru = summarizeVisualization(create('lru'));
    const hits = Number(value(lru, 'Hits'));
    const misses = Number(value(lru, 'Misses'));
    expect(hits + misses).toBe(12);
    expect(Number(value(lru, 'Evictions'))).toBe(misses - 3);

    const sort = create('sorting');
    if (sort.type !== 'sorting') throw new Error('expected sorting');
    const rows = summarizeVisualization({ ...sort, params: { ...sort.params, algorithm: 'bubble', values: [3, 2, 1] } });
    expect(value(rows, 'Swaps')).toBe('3');
  });

  it('classifies mass-spring damping from the variables', () => {
    const msd = create('mass-spring-damper');
    const critical = withVariable(withVariable(withVariable(msd, 'm', 1), 'k', 4), 'c', 4);
    expect(value(summarizeVisualization(critical), 'Behaviour')).toMatch(/critical/i);
  });
});

describe('compareSummaries', () => {
  it('aligns rows by label and flags the differences', () => {
    const rows = compareSummaries(
      [
        { label: 'a', value: '1' },
        { label: 'b', value: '2' },
      ],
      [
        { label: 'a', value: '1' },
        { label: 'c', value: '3' },
      ],
    );
    expect(rows).toEqual([
      { label: 'a', a: '1', b: '1', differs: false },
      { label: 'b', a: '2', b: '-', differs: true },
      { label: 'c', a: '-', b: '3', differs: true },
    ]);
  });

  it('shows a changed slider as a difference between two runs', () => {
    const base = create('phase-portrait');
    const other = withVariable(base, 'a', -2);
    const rows = compareSummaries(summarizeVisualization(base), summarizeVisualization(other));
    expect(rows.find((r) => r.label.startsWith('a'))?.differs).toBe(true);
  });
});
