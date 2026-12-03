import {
  autoIndent,
  indent,
  insertText,
  lineCount,
  longestLine,
  outdent,
  toggleComment,
} from '@/features/code/editing';

const at = (n: number) => ({ start: n, end: n });

describe('code editing', () => {
  it('Tab inserts spaces to the next indent stop', () => {
    expect(indent('ab', at(1), 4)).toEqual({ text: 'a   b', selection: at(4) });
    expect(indent('', at(0), 2)).toEqual({ text: '  ', selection: at(2) });
  });

  it('Tab indents every selected line and Shift+Tab undoes it', () => {
    const src = 'a\nb\nc';
    const ind = indent(src, { start: 0, end: 3 }, 2);
    expect(ind.text).toBe('  a\n  b\nc');
    const back = outdent(ind.text, ind.selection, 2);
    expect(back.text).toBe(src);
  });

  it('Shift+Tab removes at most one level and never crosses the line start', () => {
    const r = outdent('      x', at(7), 4);
    expect(r.text).toBe('  x');
    expect(r.selection).toEqual(at(3));
    expect(outdent('x', at(1), 4).text).toBe('x');
  });

  it('Enter keeps the indentation and adds a level after an opener', () => {
    const prev = '  if (x) {';
    const r = autoIndent(prev, prev + '\n', 'javascript', 2)!;
    expect(r.text).toBe('  if (x) {\n    ');
    expect(r.selection).toEqual(at(r.text.length));
  });

  it('Enter between brackets puts the closer on its own line', () => {
    const prev = 'f({})';
    const next = 'f({\n})';
    const r = autoIndent(prev, next, 'javascript', 2)!;
    expect(r.text).toBe('f({\n  \n})');
    expect(r.selection).toEqual(at(6));
  });

  it('Enter after a Python colon indents by four', () => {
    const prev = 'def f():';
    expect(autoIndent(prev, prev + '\n', 'python', 4)!.text).toBe('def f():\n    ');
    // A colon does not open a block in JavaScript.
    expect(autoIndent('a:', 'a:\n', 'javascript', 2)).toBeNull();
  });

  it('ignores anything that is not a single typed newline', () => {
    expect(autoIndent('ab', 'abc', 'javascript', 2)).toBeNull();
    expect(autoIndent('ab', 'a\n\nb', 'javascript', 2)).toBeNull();
    expect(autoIndent('ab', 'a\nb', 'javascript', 2)).toBeNull();
  });

  it('toggles line comments and keeps indentation', () => {
    const src = '  a()\n  b()';
    const on = toggleComment(src, { start: 0, end: src.length }, '//');
    expect(on.text).toBe('  // a()\n  // b()');
    expect(toggleComment(on.text, on.selection, '//').text).toBe(src);
    expect(toggleComment('x = 1', at(0), '#').text).toBe('# x = 1');
  });

  it('inserts symbols in place of the selection', () => {
    expect(insertText('a b', { start: 1, end: 2 }, '=>')).toEqual({
      text: 'a=>b',
      selection: at(3),
    });
  });

  it('counts lines and the longest line', () => {
    expect(lineCount('')).toBe(1);
    expect(lineCount('a\nb\n')).toBe(3);
    expect(longestLine('ab\nabcd\n\tx')).toBe(5);
  });
});
