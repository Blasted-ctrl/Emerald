import { highlight, type HighlightedLine, type TokenKind } from '@/features/code/highlight';

const kinds = (lines: HighlightedLine[], kind: TokenKind) =>
  lines
    .flat()
    .filter((t) => t.kind === kind)
    .map((t) => t.text);
const text = (lines: HighlightedLine[]) =>
  lines.map((l) => l.map((t) => t.text).join('')).join('\n');

describe('highlight', () => {
  it('keeps the text exactly and splits by line', () => {
    const src = "const x = 'a';\n/* two\nlines */ let y = `t\n${x}`;\n";
    const out = highlight(src, 'javascript');
    expect(text(out)).toBe(src);
    expect(out).toHaveLength(src.split('\n').length);
  });

  it('marks JavaScript keywords, strings, numbers, comments and calls', () => {
    const out = highlight(
      "// note\nconst n = 0x1F + 2.5e3; console.log(fn(n), 'hi', 10n)",
      'javascript',
    );
    expect(kinds(out, 'comment')).toEqual(['// note']);
    expect(kinds(out, 'keyword')).toContain('const');
    expect(kinds(out, 'number')).toEqual(['0x1F', '2.5e3', '10n']);
    expect(kinds(out, 'string')).toEqual(["'hi'"]);
    expect(kinds(out, 'builtin')).toContain('console');
    expect(kinds(out, 'function')).toEqual(expect.arrayContaining(['log', 'fn']));
  });

  it('does not treat a property named like a keyword as a keyword', () => {
    const out = highlight('obj.new = obj.class', 'javascript');
    expect(kinds(out, 'keyword')).toEqual([]);
  });

  it('handles Python comments, triple-quoted and prefixed strings and decorators', () => {
    const src = '@cache\ndef f(x):  # doc\n    s = """a\nb"""\n    return rb\'x\' if x else None\n';
    const out = highlight(src, 'python');
    expect(text(out)).toBe(src);
    expect(kinds(out, 'keyword')).toEqual(expect.arrayContaining(['def', 'return', 'if', 'else']));
    expect(kinds(out, 'comment')).toEqual(['# doc']);
    expect(kinds(out, 'string')).toEqual(['"""a', 'b"""', "rb'x'"]);
    expect(kinds(out, 'builtin')).toEqual(expect.arrayContaining(['@cache', 'None']));
  });

  it('never throws on unfinished code', () => {
    for (const src of ["'open", '/* open', '`open ${', '"""open', '0x', '1e', '@']) {
      expect(() => highlight(src, 'javascript')).not.toThrow();
      expect(() => highlight(src, 'python')).not.toThrow();
      expect(text(highlight(src, 'python'))).toBe(src);
    }
  });

  it('does not colour digits inside identifiers', () => {
    expect(kinds(highlight('x1 = y2 + 3', 'python'), 'number')).toEqual(['3']);
  });
});
