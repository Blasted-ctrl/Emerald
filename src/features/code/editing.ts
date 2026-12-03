import type { CodeLanguage } from './languages';

/**
 * Pure text-editing helpers for the code editor. Each takes the text and a
 * selection and returns the new text and selection, so they are easy to test
 * and the component only has to apply the result.
 */

export type Selection = { start: number; end: number };
export type Edit = { text: string; selection: Selection };

function lineStart(text: string, index: number): number {
  return text.lastIndexOf('\n', index - 1) + 1;
}

function leadingWhitespace(line: string): string {
  return /^[ \t]*/.exec(line)![0];
}

/** Start offsets of every line touched by the selection. */
function touchedLineStarts(text: string, sel: Selection): number[] {
  const first = lineStart(text, sel.start);
  // A selection ending at the start of a line does not touch that line.
  const endAt = sel.end > sel.start && text[sel.end - 1] === '\n' ? sel.end - 1 : sel.end;
  const starts = [first];
  let i = text.indexOf('\n', first);
  while (i !== -1 && i < endAt) {
    starts.push(i + 1);
    i = text.indexOf('\n', i + 1);
  }
  return starts;
}

/** Tab: inserts spaces at the cursor, or indents every selected line. */
export function indent(text: string, sel: Selection, size: number): Edit {
  if (sel.start === sel.end || !text.slice(sel.start, sel.end).includes('\n')) {
    const col = sel.start - lineStart(text, sel.start);
    const pad = ' '.repeat(size - (col % size));
    const out = text.slice(0, sel.start) + pad + text.slice(sel.end);
    const at = sel.start + pad.length;
    return { text: out, selection: { start: at, end: at } };
  }
  const pad = ' '.repeat(size);
  const starts = touchedLineStarts(text, sel);
  let out = text;
  for (let k = starts.length - 1; k >= 0; k--)
    out = out.slice(0, starts[k]) + pad + out.slice(starts[k]);
  return {
    text: out,
    selection: { start: sel.start + pad.length, end: sel.end + pad.length * starts.length },
  };
}

/** Shift+Tab: removes up to one indent level from every touched line. */
export function outdent(text: string, sel: Selection, size: number): Edit {
  const starts = touchedLineStarts(text, sel);
  let out = text;
  let removedBeforeStart = 0;
  let removedTotal = 0;
  for (let k = starts.length - 1; k >= 0; k--) {
    const s = starts[k]!;
    const ws = leadingWhitespace(out.slice(s, s + size + 1));
    const n = ws.startsWith('\t') ? 1 : Math.min(size, ws.length);
    if (n === 0) continue;
    out = out.slice(0, s) + out.slice(s + n);
    removedTotal += n;
    if (k === 0) removedBeforeStart = Math.min(n, Math.max(0, sel.start - s));
  }
  const start = Math.max(starts[0]!, sel.start - removedBeforeStart);
  return { text: out, selection: { start, end: Math.max(start, sel.end - removedTotal) } };
}

const OPENERS: Record<string, string> = { '{': '}', '[': ']', '(': ')' };

/**
 * When `next` is `prev` with a single newline typed, carries the previous
 * line's indentation onto the new line and adds a level after an opening
 * bracket (or a colon in Python). Typing Enter between a bracket pair puts
 * the closing bracket on its own line. Returns null for any other change.
 */
export function autoIndent(
  prev: string,
  next: string,
  language: CodeLanguage,
  size: number,
): Edit | null {
  if (next.length !== prev.length + 1) return null;
  let p = 0;
  while (p < prev.length && prev[p] === next[p]) p += 1;
  if (next[p] !== '\n' || next.slice(p + 1) !== prev.slice(p)) return null;

  const before = prev.slice(lineStart(prev, p), p);
  const base = leadingWhitespace(before);
  const trimmed = before.trimEnd();
  const lastChar = trimmed[trimmed.length - 1] ?? '';
  const opens =
    language === 'python' ? lastChar === ':' || lastChar in OPENERS : lastChar in OPENERS;
  const inner = opens ? base + ' '.repeat(size) : base;
  const after = prev.slice(p);
  const closesNext =
    lastChar in OPENERS &&
    after.trimStart().startsWith(OPENERS[lastChar]!) &&
    /^[ \t]*[)\]}]/.test(after);

  if (!inner && !closesNext) return null;
  if (closesNext) {
    const rest = after.replace(/^[ \t]*/, '');
    const text = prev.slice(0, p) + '\n' + inner + '\n' + base + rest;
    const at = p + 1 + inner.length;
    return { text, selection: { start: at, end: at } };
  }
  const text = prev.slice(0, p) + '\n' + inner + after;
  const at = p + 1 + inner.length;
  return { text, selection: { start: at, end: at } };
}

/** Comments out the touched lines, or uncomments them when all already are. */
export function toggleComment(text: string, sel: Selection, marker: string): Edit {
  const starts = touchedLineStarts(text, sel);
  const lineAt = (s: number) => {
    const e = text.indexOf('\n', s);
    return text.slice(s, e === -1 ? text.length : e);
  };
  const lines = starts.map(lineAt);
  const nonBlank = lines.filter((l) => l.trim());
  const allCommented =
    nonBlank.length > 0 && nonBlank.every((l) => l.trimStart().startsWith(marker));
  let out = text;
  let delta = 0;
  let firstDelta = 0;
  for (let k = starts.length - 1; k >= 0; k--) {
    const s = starts[k]!;
    const line = lines[k]!;
    if (!line.trim()) continue;
    const ws = leadingWhitespace(line).length;
    if (allCommented) {
      const n = line.slice(ws).startsWith(marker + ' ') ? marker.length + 1 : marker.length;
      out = out.slice(0, s + ws) + out.slice(s + ws + n);
      delta -= n;
      if (k === 0) firstDelta = -n;
    } else {
      out = out.slice(0, s + ws) + marker + ' ' + out.slice(s + ws);
      delta += marker.length + 1;
      if (k === 0) firstDelta = marker.length + 1;
    }
  }
  const start = Math.max(starts[0]!, sel.start + firstDelta);
  return { text: out, selection: { start, end: Math.max(start, sel.end + delta) } };
}

/** Inserts `snippet` in place of the selection (used by the symbol bar). */
export function insertText(text: string, sel: Selection, snippet: string): Edit {
  const out = text.slice(0, sel.start) + snippet + text.slice(sel.end);
  const at = sel.start + snippet.length;
  return { text: out, selection: { start: at, end: at } };
}

export function lineCount(text: string): number {
  let n = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n += 1;
  return n;
}

export function longestLine(text: string): number {
  let max = 0;
  let cur = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      if (cur > max) max = cur;
      cur = 0;
    } else cur += text[i] === '\t' ? 4 : 1;
  }
  return Math.max(max, cur);
}
