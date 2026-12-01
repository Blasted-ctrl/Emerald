import { render, screen } from '@testing-library/react-native';
import { createElement } from 'react';

import { RichText } from '@/components/rich';
import { parseRich } from '@/components/rich/parse';

// ThemeProvider pulls in the settings store (SQLite); the default theme is all we need.
jest.mock('@/stores/settingsStore', () => ({ useSetting: () => 'dark' }));
// theme/tokens imports Easing from Reanimated, whose native worklets runtime is absent under Jest.
jest.mock('react-native-reanimated', () => ({ Easing: { bezier: () => (t: number) => t } }));

const SAMPLE = [
  '# Laplace transform',
  '',
  'The transform of $f$ is defined as',
  '',
  '$$\\mathcal{L}\\{f\\}(s) = \\int_0^\\infty e^{-st} f(t)\\,dt$$',
  '',
  '- **Linearity** holds for all $a, b$',
  '- Shift rule',
  '  1. nested item',
  '- [x] checked task',
  '',
  '| Function | Transform |',
  '|:--|:--:|',
  '| $1$ | $\\frac{1}{s}$ |',
  '| `t` | *ramp* |',
  '',
  '```python',
  'print("$not math$")',
  '```',
  '',
  '> A quote with [a link](https://example.com) and ~~old~~ text.',
  '',
  '---',
  '',
  'It costs $5 and $10, or \\$20.',
].join('\n');

describe('parseRich', () => {
  it('maps the sample to the expected block types', () => {
    const doc = parseRich(SAMPLE);
    expect(doc.blocks.map((b) => b.token.type)).toEqual([
      'heading',
      'paragraph',
      'paragraph',
      'list',
      'table',
      'code',
      'blockquote',
      'hr',
      'paragraph',
    ]);
    expect(doc.segments.filter((s) => s.kind !== 'raw')).toHaveLength(5);
  });

  it('memoises by text', () => {
    expect(parseRich(SAMPLE)).toBe(parseRich(SAMPLE));
  });

  it('never throws on partial streaming text', () => {
    for (let n = 0; n <= SAMPLE.length; n += 7) {
      expect(() => parseRich(SAMPLE.slice(0, n), true)).not.toThrow();
    }
  });
});

describe('RichText', () => {
  it('renders headings, lists, tables, code and math without throwing', async () => {
    await render(createElement(RichText, { text: SAMPLE }));

    expect(screen.getByText('Laplace transform')).toBeTruthy();
    expect(screen.getByText(/The transform of/)).toBeTruthy();
    expect(screen.getByText('Linearity')).toBeTruthy();
    expect(screen.getByText('nested item')).toBeTruthy();
    expect(screen.getByText('checked task')).toBeTruthy();
    expect(screen.getByText('Function')).toBeTruthy();
    expect(screen.getByText('Transform')).toBeTruthy();
    expect(screen.getByText('ramp')).toBeTruthy();
    expect(screen.getByText('python')).toBeTruthy();
    expect(screen.getByText('print("$not math$")')).toBeTruthy();
    expect(screen.getByText('a link')).toBeTruthy();
    expect(screen.getByText(/It costs \$5 and \$10, or \$20\./)).toBeTruthy();

    // Formulas render as images labelled with their TeX.
    expect(screen.getByLabelText('f')).toBeTruthy();
    expect(screen.getByLabelText('\\frac{1}{s}')).toBeTruthy();
    expect(screen.getByLabelText('\\mathcal{L}\\{f\\}(s) = \\int_0^\\infty e^{-st} f(t)\\,dt')).toBeTruthy();
    expect(screen.getByRole('link')).toBeTruthy();
    expect(screen.getByRole('header')).toBeTruthy();
  });

  it('falls back to raw TeX for invalid formulas', async () => {
    await render(createElement(RichText, { text: 'Broken: $\\frac{a}$ here', size: 'small' }));
    expect(screen.getByText('$\\frac{a}$')).toBeTruthy();
  });

  it('shows unfinished display math as plain text while streaming', async () => {
    await render(createElement(RichText, { text: 'Then $$\\int_0^1 x', streaming: true }));
    expect(screen.getByText('Then $$\\int_0^1 x')).toBeTruthy();
  });
});
