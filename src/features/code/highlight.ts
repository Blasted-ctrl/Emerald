import type { CodeLanguage } from './languages';

/**
 * A small, forgiving syntax highlighter for the Code Lab. It is a single
 * left-to-right scan (no regex backtracking over the whole text), so it stays
 * fast while typing and never throws on half-written code. Multi-line tokens
 * (block comments, template strings, triple-quoted strings) are split per line.
 */

export type TokenKind =
  'plain' | 'keyword' | 'string' | 'number' | 'comment' | 'builtin' | 'function' | 'punct';
export type Token = { kind: TokenKind; text: string };
export type HighlightedLine = Token[];

const JS_KEYWORDS = new Set(
  'async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield'.split(
    ' ',
  ),
);
const JS_BUILTINS = new Set(
  'true false null undefined NaN Infinity console Math JSON Array Object String Number Boolean Symbol BigInt Map Set WeakMap WeakSet Promise Date RegExp Error TypeError RangeError SyntaxError parseInt parseFloat isNaN isFinite setTimeout setInterval clearTimeout clearInterval structuredClone globalThis'.split(
    ' ',
  ),
);
const PY_KEYWORDS = new Set(
  'and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield'.split(
    ' ',
  ),
);
const PY_BUILTINS = new Set(
  'True False None self cls print len range enumerate zip map filter sorted reversed sum min max abs round int float str bool list dict set tuple type isinstance issubclass input open iter next any all repr format divmod pow hash id super object Exception ValueError TypeError KeyError IndexError StopIteration'.split(
    ' ',
  ),
);

const PUNCT = new Set('{}[]();,.:?+-*/%=<>!&|^~@'.split(''));

function isIdentStart(c: string): boolean {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$' || c > '\u007f';
}
function isIdentPart(c: string): boolean {
  return isIdentStart(c) || (c >= '0' && c <= '9');
}
function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= '0' && c <= '9';
}

class LineBuilder {
  readonly lines: HighlightedLine[] = [[]];

  push(kind: TokenKind, text: string): void {
    const parts = text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) this.lines.push([]);
      if (!part) return;
      const line = this.lines[this.lines.length - 1]!;
      const last = line[line.length - 1];
      if (last && last.kind === kind) last.text += part;
      else line.push({ kind, text: part });
    });
  }
}

/** Index just past a quoted string starting at `start` (the quote), stopping at a newline when `singleLine`. */
function scanString(src: string, start: number, quote: string, singleLine: boolean): number {
  let i = start + quote.length;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (singleLine && c === '\n') return i;
    if (src.startsWith(quote, i)) return i + quote.length;
    i += 1;
  }
  return src.length;
}

function scanNumber(src: string, start: number): number {
  let i = start;
  if (src[i] === '0' && /[xXbBoO]/.test(src[i + 1] ?? '')) {
    i += 2;
    while (i < src.length && /[0-9a-fA-F_]/.test(src[i]!)) i += 1;
    return src[i] === 'n' ? i + 1 : i;
  }
  while (i < src.length && /[0-9_]/.test(src[i]!)) i += 1;
  if (src[i] === '.' && isDigit(src[i + 1])) {
    i += 1;
    while (i < src.length && /[0-9_]/.test(src[i]!)) i += 1;
  }
  if (
    (src[i] === 'e' || src[i] === 'E') &&
    (isDigit(src[i + 1]) || ((src[i + 1] === '+' || src[i + 1] === '-') && isDigit(src[i + 2])))
  ) {
    i += 2;
    while (i < src.length && isDigit(src[i])) i += 1;
  }
  if (src[i] === 'n' || src[i] === 'j' || src[i] === 'J') i += 1;
  return i;
}

function nextNonSpace(src: string, from: number): string | undefined {
  let i = from;
  while (i < src.length && (src[i] === ' ' || src[i] === '\t')) i += 1;
  return src[i];
}

export function highlight(src: string, language: CodeLanguage): HighlightedLine[] {
  const out = new LineBuilder();
  const py = language === 'python';
  const keywords = py ? PY_KEYWORDS : JS_KEYWORDS;
  const builtins = py ? PY_BUILTINS : JS_BUILTINS;
  let i = 0;
  let plainStart = 0;
  const flushPlain = (to: number) => {
    if (to > plainStart) out.push('plain', src.slice(plainStart, to));
  };
  const emit = (kind: TokenKind, end: number) => {
    flushPlain(i);
    out.push(kind, src.slice(i, end));
    i = end;
    plainStart = end;
  };

  while (i < src.length) {
    const c = src[i]!;
    const next = src[i + 1];

    // Comments
    if (py && c === '#') {
      const end = src.indexOf('\n', i);
      emit('comment', end === -1 ? src.length : end);
      continue;
    }
    if (!py && c === '/' && next === '/') {
      const end = src.indexOf('\n', i);
      emit('comment', end === -1 ? src.length : end);
      continue;
    }
    if (!py && c === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      emit('comment', end === -1 ? src.length : end + 2);
      continue;
    }

    // Strings
    if (py) {
      // Optional prefix (r, b, f, u, rb, br, fr, rf) directly before a quote.
      const m = /^([rRbBfFuU]{1,2})?('''|"""|'|")/.exec(src.slice(i, i + 5));
      if (m && (m[1] === undefined || i === 0 || !isIdentPart(src[i - 1]!))) {
        const quote = m[2]!;
        const prefix = m[1]?.length ?? 0;
        const end = scanString(src, i + prefix, quote, quote.length === 1);
        emit('string', end);
        continue;
      }
    } else if (c === '"' || c === "'") {
      emit('string', scanString(src, i, c, true));
      continue;
    } else if (c === '`') {
      emit('string', scanString(src, i, '`', false));
      continue;
    }

    // Numbers (not the tail of an identifier such as x1)
    if ((isDigit(c) || (c === '.' && isDigit(next))) && (i === 0 || !isIdentPart(src[i - 1]!))) {
      emit('number', scanNumber(src, i));
      continue;
    }

    // Identifiers
    if (isIdentStart(c)) {
      let end = i + 1;
      while (end < src.length && isIdentPart(src[end]!)) end += 1;
      const word = src.slice(i, end);
      const prev = i > 0 ? src[i - 1] : undefined;
      const afterDot = prev === '.';
      if (!afterDot && keywords.has(word)) emit('keyword', end);
      else if (!afterDot && builtins.has(word)) emit('builtin', end);
      else if (nextNonSpace(src, end) === '(') emit('function', end);
      else {
        i = end;
      }
      continue;
    }

    // Python decorators
    if (py && c === '@' && isIdentStart(next ?? '')) {
      let end = i + 1;
      while (end < src.length && (isIdentPart(src[end]!) || src[end] === '.')) end += 1;
      emit('builtin', end);
      continue;
    }

    if (PUNCT.has(c)) {
      let end = i + 1;
      while (
        end < src.length &&
        PUNCT.has(src[end]!) &&
        !(src[end] === '/' && (src[end + 1] === '/' || src[end + 1] === '*'))
      )
        end += 1;
      emit('punct', end);
      continue;
    }
    i += 1;
  }
  flushPlain(src.length);
  return out.lines;
}

/** Above this size the editor shows plain text: highlighting cost grows with every keystroke. */
export const HIGHLIGHT_MAX_CHARS = 40_000;
