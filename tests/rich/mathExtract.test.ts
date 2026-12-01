/**
 * @jest-environment node
 */
import {
  extractMath,
  PLACEHOLDER_SPLIT,
  placeholder,
  restorePlaceholders,
  type MathSegment,
} from '@/components/rich/mathExtract';

/** The extracted source with placeholders shown as `[kind:tex]` for readability. */
function show(text: string, streaming = false) {
  const { source, segments } = extractMath(text, streaming);
  const parts = source.split(PLACEHOLDER_SPLIT);
  const readable = parts
    .map((part, i) => {
      if (i % 2 === 0) return part;
      const seg = segments[Number(part)] as MathSegment;
      return seg.kind === 'raw' ? `[raw:${seg.raw}]` : `[${seg.kind}:${seg.tex}]`;
    })
    .join('');
  return { readable, segments, source };
}

describe('extractMath', () => {
  it('extracts inline $...$ and \\(...\\)', () => {
    expect(show('Let $x^2$ and \\(y_1\\) be given.').readable).toBe(
      'Let [inline:x^2] and [inline:y_1] be given.',
    );
  });

  it('extracts display $$...$$ and \\[...\\], including multi-line', () => {
    expect(show('A\n\n$$\\frac{a}{b}$$\n\nB').readable).toBe('A\n\n[display:\\frac{a}{b}]\n\nB');
    expect(show('\\[\n  a = b \\\\\n  c = d\n\\]').readable).toBe('[display:a = b \\\\\n  c = d]');
  });

  it('keeps the original source on each segment', () => {
    const { segments, source } = show('x $a_1$ y');
    expect(segments[0]).toEqual({ kind: 'inline', tex: 'a_1', raw: '$a_1$' });
    expect(restorePlaceholders(source, segments)).toBe('x $a_1$ y');
  });

  it('leaves currency alone', () => {
    expect(show('It costs $5 and $10 today.').segments).toHaveLength(0);
    expect(show('Pay $5, or $x$ later').readable).toBe('Pay $5, or [inline:x] later');
    expect(show('between $ 5 and 6 $').segments).toHaveLength(0);
    expect(show('from $a$5 to').segments).toHaveLength(0);
  });

  it('treats \\$ as a literal dollar', () => {
    expect(show('Price: \\$5 and \\$x\\$').segments).toHaveLength(0);
    expect(show('Price: \\$5 and \\$x\\$').source).toBe('Price: \\$5 and \\$x\\$');
    expect(show('$a \\$ b$').readable).toBe('[inline:a \\$ b]');
  });

  it('does not extract math from code spans or fenced code', () => {
    expect(show('Use `$x$` literally, but $y$ is math').readable).toBe(
      'Use `$x$` literally, but [inline:y] is math',
    );
    const fenced = '```tex\n$$\\int x$$ and $y$\n```\n\nAfter $z$';
    expect(show(fenced).readable).toBe('```tex\n$$\\int x$$ and $y$\n```\n\nAfter [inline:z]');
    expect(show('~~~\n\\(a\\)\n~~~').segments).toHaveLength(0);
  });

  it('never lets a formula cross a blank line', () => {
    expect(show('$a\n\nb$').segments).toHaveLength(0);
    expect(show('$a\nb$').readable).toBe('[inline:a\nb]');
  });

  it('leaves unclosed delimiters as text when not streaming', () => {
    expect(show('cost $$ and more').readable).toBe('cost $$ and more');
    expect(show('open \\[ x').readable).toBe('open [raw:\\[] x');
    expect(show('half $x').segments).toHaveLength(0);
  });

  it('turns an unclosed display formula or fence at the end into raw text while streaming', () => {
    expect(show('So $$\\int_0^1 x', true).readable).toBe('So [raw:$$\\int_0^1 x]');
    expect(show('So \\[\\sum_i', true).readable).toBe('So [raw:\\[\\sum_i]');
    expect(show('Code:\n```py\nx = $1', true).readable).toBe('Code:\n[raw:```py\nx = $1]');
    // Once closed, the same text becomes math / code.
    expect(show('So $$\\int_0^1 x$$', true).readable).toBe('So [display:\\int_0^1 x]');
  });

  it('strips stray placeholder characters from input', () => {
    const fake = placeholder(0);
    const { source, segments } = extractMath(`${fake} $x$`);
    expect(segments).toHaveLength(1);
    expect(source.split(PLACEHOLDER_SPLIT)).toEqual(['0 ', '0', '']);
  });

  it('never throws on awkward input', () => {
    for (const text of ['$', '$$', '\\', '\\(', '`', '```', '$`$`', '$$$$', '\\[\\]', '$ $']) {
      expect(() => extractMath(text, true)).not.toThrow();
      expect(() => extractMath(text, false)).not.toThrow();
    }
  });
});
